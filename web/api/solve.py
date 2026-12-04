"""Spike: confirm OR-Tools CP-SAT runs as a Vercel Python function next to the Next.js app."""

import json
import time
from http.server import BaseHTTPRequestHandler


def tiny_solve():
    started = time.perf_counter()
    from ortools.sat.python import cp_model  # imported here so import time is measured
    import ortools

    imported = time.perf_counter()
    model = cp_model.CpModel()
    x = [model.NewBoolVar(f"x{i}") for i in range(20)]
    model.Add(sum(x) == 7)
    model.Maximize(sum((i % 5) * v for i, v in enumerate(x)))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 5
    status = solver.Solve(model)
    done = time.perf_counter()
    return {
        "ortools_version": ortools.__version__,
        "status": solver.StatusName(status),
        "objective": solver.ObjectiveValue(),
        "import_ms": round((imported - started) * 1000),
        "solve_ms": round((done - imported) * 1000),
    }


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            body = json.dumps(tiny_solve()).encode()
            self.send_response(200)
        except Exception as error:  # report the failure instead of a bare 500
            body = json.dumps({"error": repr(error)}).encode()
            self.send_response(500)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)
