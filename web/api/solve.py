"""Schedule solver: OR-Tools CP-SAT as a Vercel Python function.

The Next.js app builds the input (rules stay in TypeScript), posts it here and
checks every shift that comes back. This file only chooses shifts:

* candidates: for each person, day and job, the shift shapes that fit plus
  every whole-hour start and length inside the hours the person may work;
* hard rules: one shift per person per day, weekly maximum hours, rest
  between consecutive days;
* soft goals, in order of weight: cover the staffing need, keep requested
  shifts, keep cost and overtime down, reach minimum then preferred hours,
  stay within the preferred shift length and weekly hours target, prefer shift
  shapes and primary jobs, avoid extra people. Soft goals give way to coverage.

POST /api/solve with header x-solver-secret and the JSON input.
GET  /api/solve runs a small built-in example (no secret, fixed size).
"""

import hashlib
import hmac
import json
import os
import time
from http.server import BaseHTTPRequestHandler

SLOTS_PER_DAY = 96
SLOTS_PER_HOUR = 4
MAX_BODY_BYTES = 4 * 1024 * 1024
MAX_CANDIDATES = 120_000
DEFAULT_RATE_CENTS = 1500

# One place for the trade-offs. Units: per person-hour, per slot or per shift.
WEIGHTS = {
    "under_per_hour": 10_000,  # a needed person-hour left empty
    "fixed_bonus": 50_000,  # a shift the manager asked for
    "min_short_per_slot": 75,  # below the person's minimum weekly hours
    "pref_dev_per_slot": 12,  # away from the person's preferred weekly hours
    "non_shape": 30,  # a shift that is not one of the saved shapes
    "non_primary": 40,  # not the person's primary job
    "over_per_hour": 20,  # more people than the need
    "long_shift_per_slot": 150,  # paid time past the preferred longest shift
    "over_target_per_slot": 100,  # weekly time past the weekly hours target
    # cost: pay rate x paid hours, in dimes; overtime adds half the rate
}


def expected_secret():
    secret = os.environ.get("SOLVER_SECRET")
    if secret:
        return secret
    auth = os.environ.get("AUTH_SECRET")
    if auth:
        return hashlib.sha256(("schedmaker-solver:" + auth).encode()).hexdigest()
    return None


def paid_slots(length, meal_deductions):
    paid = length
    for after, duration in meal_deductions:
        if length > after:
            paid -= duration
    return max(paid, 0)


def covered_hours(start, end):
    first = -(-start // SLOTS_PER_HOUR)  # ceil
    last = end // SLOTS_PER_HOUR
    return range(first, last)


def fits(start, end, allowed):
    return any(start >= a and end <= b for a, b in allowed)


def build_candidates(data, length_step):
    shapes = data.get("shapes") or []
    min_len = max(int(data.get("minShiftSlots", 16)), 1)
    max_len_global = int(data.get("maxShiftSlots", 40))
    meal_deductions = [tuple(int(v) for v in pair) for pair in data.get("mealDeductions") or []]
    needs = {int(day["index"]): day.get("needs") or {} for day in data.get("days") or []}

    candidates = []
    for e_index, employee in enumerate(data.get("employees") or []):
        jobs = employee.get("jobs") or []
        fixed = employee.get("fixed") or []
        for day in employee.get("days") or []:
            d = int(day["index"])
            allowed = [(int(a), int(b)) for a, b in day.get("allowed") or []]
            max_len = min(int(day.get("maxShiftSlots", max_len_global)), max_len_global)
            day_needs = needs.get(d, {})
            for job in jobs:
                job_id = job["id"]
                job_need = day_needs.get(job_id)
                options = {}
                if job_need and any(job_need) and max_len >= min_len:
                    for shape in shapes:
                        if shape.get("jobIds") and job_id not in shape["jobIds"]:
                            continue
                        if shape.get("dayIndexes") is not None and d not in shape["dayIndexes"]:
                            continue
                        s, t = int(shape["startSlot"]), int(shape["endSlot"])
                        if t - s < min_len or t - s > max_len or not fits(s, t, allowed):
                            continue
                        options[(s, t)] = shape.get("id")
                    lengths = list(range(-(-min_len // SLOTS_PER_HOUR) * SLOTS_PER_HOUR, max_len + 1, length_step))
                    for a, b in allowed:
                        first = -(-a // SLOTS_PER_HOUR) * SLOTS_PER_HOUR
                        for s in range(first, b, SLOTS_PER_HOUR):
                            for length in lengths:
                                t = s + length
                                if t > b:
                                    break
                                options.setdefault((s, t), None)
                for (s, t), shape_id in options.items():
                    hours = [h for h in covered_hours(s, t) if 0 <= h < 24]
                    if not any(job_need[h] > 0 for h in hours):
                        continue
                    candidates.append(
                        {
                            "e": e_index,
                            "d": d,
                            "job": job_id,
                            "primary": bool(job.get("primary")),
                            "rate": int(job.get("rateCents") or DEFAULT_RATE_CENTS),
                            "s": s,
                            "t": t,
                            "hours": hours,
                            "paid": paid_slots(t - s, meal_deductions),
                            "shape": shape_id,
                            "fixed": False,
                        }
                    )
            # Requested shifts are always candidates, even outside the usual hours.
            for item in fixed:
                if int(item["dayIndex"]) != d:
                    continue
                s, t = int(item["startSlot"]), int(item["endSlot"])
                job_id = item.get("jobId") or (jobs[0]["id"] if jobs else None)
                job = next((j for j in jobs if j["id"] == job_id), None)
                if job is None or t <= s:
                    continue
                match = next(
                    (c for c in candidates if c["e"] == e_index and c["d"] == d and c["job"] == job_id and c["s"] == s and c["t"] == t),
                    None,
                )
                if match:
                    match["fixed"] = True
                    continue
                candidates.append(
                    {
                        "e": e_index,
                        "d": d,
                        "job": job_id,
                        "primary": bool(job.get("primary")),
                        "rate": int(job.get("rateCents") or DEFAULT_RATE_CENTS),
                        "s": s,
                        "t": t,
                        "hours": [h for h in covered_hours(s, t) if 0 <= h < 24],
                        "paid": paid_slots(t - s, meal_deductions),
                        "shape": None,
                        "fixed": True,
                    }
                )
    return candidates


def solve(data):
    from ortools.sat.python import cp_model

    started = time.perf_counter()
    candidates = build_candidates(data, SLOTS_PER_HOUR)
    if len(candidates) > MAX_CANDIDATES:
        candidates = build_candidates(data, 2 * SLOTS_PER_HOUR)
    if len(candidates) > MAX_CANDIDATES:
        return {"status": "TOO_LARGE", "error": "Too many possible shifts to compare.", "candidates": len(candidates)}

    employees = data.get("employees") or []
    days = data.get("days") or []
    shapes_exist = bool(data.get("shapes"))
    overtime = data.get("overtime") or {}
    min_rest = int(data.get("minRestSlots") or 0)
    preferred_len = int(data.get("preferredShiftSlots") or 0)

    model = cp_model.CpModel()
    x = [model.NewBoolVar(f"x{i}") for i in range(len(candidates))]
    objective = []

    by_emp_day = {}
    for i, c in enumerate(candidates):
        by_emp_day.setdefault((c["e"], c["d"]), []).append(i)

    # One shift per person per day.
    work = {}
    for key, ids in by_emp_day.items():
        if len(ids) > 1:
            model.Add(sum(x[i] for i in ids) <= 1)
        work[key] = ids

    # Rest between consecutive days.
    if min_rest > 0:
        big = 3 * SLOTS_PER_DAY
        for (e, d), ids in by_emp_day.items():
            nxt = by_emp_day.get((e, d + 1))
            if not nxt:
                continue
            end_today = sum(candidates[i]["t"] * x[i] for i in ids)
            start_next = sum(candidates[i]["s"] * x[i] for i in nxt)
            worked = sum(x[i] for i in ids) + sum(x[i] for i in nxt)
            model.Add(start_next + SLOTS_PER_DAY - end_today >= min_rest - big * (2 - worked))

    # Weekly hours.
    weekly_after = overtime.get("weeklyAfterSlots") if overtime.get("enabled") else None
    daily_after = overtime.get("dailyAfterSlots") if overtime.get("enabled") else None
    for e, employee in enumerate(employees):
        ids = [i for i, c in enumerate(candidates) if c["e"] == e]
        if not ids:
            continue
        already = int(employee.get("fixedSlots") or 0)
        total = sum(candidates[i]["paid"] * x[i] for i in ids) + already
        cap = employee.get("maxSlots")
        if cap is not None:
            model.Add(total <= max(int(cap), already))
        horizon = already + sum(candidates[i]["paid"] for i in ids) + 1
        minimum = employee.get("minSlots")
        if minimum:
            short = model.NewIntVar(0, int(minimum), f"short{e}")
            model.Add(short >= int(minimum) - total)
            objective.append(WEIGHTS["min_short_per_slot"] * short)
        target = employee.get("targetSlots")
        if target:
            over_target = model.NewIntVar(0, horizon, f"tgt{e}")
            model.Add(over_target >= total - int(target))
            objective.append(WEIGHTS["over_target_per_slot"] * over_target)
        preferred = employee.get("prefSlots")
        if preferred:
            dev = model.NewIntVar(0, horizon + int(preferred), f"dev{e}")
            model.Add(dev >= total - int(preferred))
            model.Add(dev >= int(preferred) - total)
            objective.append(WEIGHTS["pref_dev_per_slot"] * dev)
        if weekly_after is not None:
            ot = model.NewIntVar(0, horizon, f"ot{e}")
            model.Add(ot >= total - int(weekly_after))
            rates = [candidates[i]["rate"] for i in ids]
            premium = max(1, round(sum(rates) / len(rates) / 2 / SLOTS_PER_HOUR / 10))
            objective.append(premium * ot)

    # Per shift: pay, daily overtime, shape and job preferences, requests.
    for i, c in enumerate(candidates):
        cost = round(c["rate"] * c["paid"] / SLOTS_PER_HOUR / 10)
        if preferred_len and c["paid"] > preferred_len:
            cost += WEIGHTS["long_shift_per_slot"] * (c["paid"] - preferred_len)
        if daily_after is not None and c["paid"] > int(daily_after):
            cost += round(c["rate"] / 2 * (c["paid"] - int(daily_after)) / SLOTS_PER_HOUR / 10)
        if shapes_exist and c["shape"] is None:
            cost += WEIGHTS["non_shape"]
        if not c["primary"]:
            cost += WEIGHTS["non_primary"]
        if c["fixed"]:
            cost -= WEIGHTS["fixed_bonus"]
        objective.append(cost * x[i])

    # Coverage per job, day and hour.
    cover = {}
    for i, c in enumerate(candidates):
        for h in c["hours"]:
            cover.setdefault((c["d"], c["job"], h), []).append(i)
    under_vars = {}
    for day in days:
        d = int(day["index"])
        for job_id, need in (day.get("needs") or {}).items():
            for h, count in enumerate(need):
                count = int(count)
                if count <= 0:
                    continue
                ids = cover.get((d, job_id, h), [])
                under = model.NewIntVar(0, count, f"u{d}_{job_id}_{h}")
                model.Add(sum(x[i] for i in ids) + under >= count)
                objective.append(WEIGHTS["under_per_hour"] * under)
                under_vars[(d, job_id, h)] = under
    for (d, job_id, h), ids in cover.items():
        need = 0
        for day in days:
            if int(day["index"]) == d:
                row = (day.get("needs") or {}).get(job_id)
                need = int(row[h]) if row else 0
        over = model.NewIntVar(0, len(ids), f"o{d}_{job_id}_{h}")
        model.Add(over >= sum(x[i] for i in ids) - need)
        objective.append(WEIGHTS["over_per_hour"] * over)

    if objective:
        model.Minimize(sum(objective))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = float(min(max(data.get("timeLimitSeconds") or 20, 1), 40))
    solver.parameters.num_workers = 4
    built = time.perf_counter()
    status = solver.Solve(model)
    done = time.perf_counter()
    status_name = solver.StatusName(status)

    result = {
        "status": status_name,
        "candidates": len(candidates),
        "buildMs": round((built - started) * 1000),
        "solveMs": round((done - built) * 1000),
        "shifts": [],
        "unfilled": [],
    }
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return result
    result["objective"] = solver.ObjectiveValue()

    for i, c in enumerate(candidates):
        if solver.Value(x[i]):
            result["shifts"].append(
                {
                    "employeeId": employees[c["e"]]["id"],
                    "jobId": c["job"],
                    "dayIndex": c["d"],
                    "startSlot": c["s"],
                    "endSlot": c["t"],
                    "shapeId": c["shape"],
                    "fixed": c["fixed"],
                }
            )

    # Needs nobody covered, as blocks for Unassigned shifts.
    max_len = int(data.get("maxShiftSlots", 40))
    under_by = {}
    for (d, job_id, h), var in under_vars.items():
        value = solver.Value(var)
        if value > 0:
            under_by.setdefault((d, job_id), [0] * 24)[h] = value
    for (d, job_id), row in sorted(under_by.items()):
        for layer in range(1, max(row) + 1):
            h = 0
            while h < 24:
                if row[h] >= layer:
                    first = h
                    while h < 24 and row[h] >= layer:
                        h += 1
                    s, t = first * SLOTS_PER_HOUR, h * SLOTS_PER_HOUR
                    while s < t:
                        end = min(t, s + max_len)
                        result["unfilled"].append({"jobId": job_id, "dayIndex": d, "startSlot": s, "endSlot": end})
                        s = end
                else:
                    h += 1
    return result


def example_input():
    """Two people, one job, one day: a 9-5 need of two and a 5-9 need of one."""
    need = [0] * 24
    for h in range(9, 17):
        need[h] = 2
    for h in range(17, 21):
        need[h] = 1
    return {
        "days": [{"index": 0, "dayKey": "2026-01-05", "needs": {"server": need}}],
        "shapes": [{"id": "open", "name": "Open", "startSlot": 36, "endSlot": 68, "jobIds": [], "dayIndexes": None}],
        "minShiftSlots": 16,
        "maxShiftSlots": 40,
        "mealDeductions": [[20, 2]],
        "overtime": {"enabled": True, "dailyAfterSlots": 32, "weeklyAfterSlots": 160},
        "minRestSlots": 40,
        "employees": [
            {"id": "a", "jobs": [{"id": "server", "primary": True, "rateCents": 1800}], "maxSlots": 160,
             "days": [{"index": 0, "allowed": [[32, 96]], "maxShiftSlots": 40}]},
            {"id": "b", "jobs": [{"id": "server", "primary": True, "rateCents": 1600}], "maxSlots": 160,
             "days": [{"index": 0, "allowed": [[32, 96]], "maxShiftSlots": 40}]},
        ],
        "timeLimitSeconds": 5,
    }


class handler(BaseHTTPRequestHandler):
    def reply(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        try:
            import ortools

            result = solve(example_input())
            self.reply(200, {"ortools_version": ortools.__version__, "example": result})
        except Exception as error:  # report the failure instead of a bare 500
            self.reply(500, {"error": repr(error)})

    def do_POST(self):
        secret = expected_secret()
        if not secret:
            self.reply(503, {"error": "The solver has no secret configured."})
            return
        given = self.headers.get("x-solver-secret") or ""
        if not hmac.compare_digest(given.encode(), secret.encode()):
            self.reply(401, {"error": "Not allowed."})
            return
        length = int(self.headers.get("content-length") or 0)
        if length <= 0 or length > MAX_BODY_BYTES:
            self.reply(413, {"error": "Request body is empty or too large."})
            return
        try:
            data = json.loads(self.rfile.read(length))
        except ValueError:
            self.reply(400, {"error": "Invalid JSON."})
            return
        try:
            self.reply(200, solve(data))
        except Exception as error:
            self.reply(500, {"error": repr(error)})
