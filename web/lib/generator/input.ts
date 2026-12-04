import { prisma } from "@/lib/db";
import { ActionError } from "@/lib/permissions";
import { WEEKDAYS } from "@/lib/utils";
import { hoursForDateKey, toHoursTemplateView, visibleRange, type HoursTemplateView } from "@/lib/scheduling/hours";
import { parseMealRules, parseOvertimeRules, type MealRules, type OvertimeRules } from "@/lib/scheduling/labor-rules";
import { minorDayLimits, parseMinorRules, type MinorRules } from "@/lib/scheduling/minor-rules";
import {
  toUnavailableEntry,
  unavailableWindows,
  type UnavailableEntry,
} from "@/lib/scheduling/availability";
import {
  parseFairWorkweekRules,
  parseShiftLengthRules,
  type FairWorkweekRules,
  type ShiftLengthRules,
} from "@/lib/scheduling/generator-rules";
import { onClockMs, resolvePayRate } from "@/lib/scheduling/totals";
import { SLOT_MINUTES, SLOTS_PER_DAY, formatSlot } from "@/lib/scheduling/time-grid";
import {
  addDateKey,
  isDateKey,
  weekdayIndexOfKey,
  zonedDayKey,
  zonedDayStart,
  zonedTodayKey,
} from "@/lib/scheduling/zoned";
import { workweekStartKey } from "@/lib/scheduling/range";
import { formatInTimeZone } from "date-fns-tz";
import { requestAppliesOn, toRequestView, type ScheduleRequestView } from "@/lib/generator/requests";

const SLOT_MS = SLOT_MINUTES * 60_000;
const HOUR_SLOTS = 4;

/** What the Python solver receives. Mirrors `api/solve.py`. */
export type SolverInput = {
  days: { index: number; dayKey: string; needs: Record<string, number[]> }[];
  shapes: { id: string; name: string; startSlot: number; endSlot: number; jobIds: string[]; dayIndexes: number[] | null }[];
  minShiftSlots: number;
  maxShiftSlots: number;
  /** Soft: on-clock slots a shift should stay within. */
  preferredShiftSlots: number | null;
  mealDeductions: [number, number][];
  overtime: { enabled: boolean; dailyAfterSlots: number; weeklyAfterSlots: number };
  minRestSlots: number;
  employees: {
    id: string;
    jobs: { id: string; primary: boolean; rateCents: number | null }[];
    fixedSlots: number;
    minSlots: number | null;
    prefSlots: number | null;
    maxSlots: number | null;
    /** Soft: weekly slots to stay at or under (company target, when no preferred hours). */
    targetSlots: number | null;
    days: { index: number; allowed: [number, number][]; maxShiftSlots: number }[];
    fixed: { dayIndex: number; startSlot: number; endSlot: number; jobId: string | null }[];
  }[];
  timeLimitSeconds: number;
};

export type KeptShift = {
  id: string;
  teamId: string;
  companyName: string;
  sameTeam: boolean;
  userId: string | null;
  jobId: string | null;
  published: boolean;
  start: string;
  stop: string;
  breaks: { start: string; stop: string }[];
};

/** Why a person cannot work part of a day; kept for "Why this shift?". */
export type BlockedTime = { startSlot: number; endSlot: number; reason: string };

export type EmployeeContext = {
  id: string;
  name: string;
  birthDate: Date | null;
  mealBreakWaiver: boolean;
  jobs: { id: string; name: string; primary: boolean; rate: number | null }[];
  minHours: number | null;
  preferredHours: number | null;
  maxHours: number | null;
  /** Company weekly hours target, when the person has no preferred hours. */
  targetHours: number | null;
  /** On-clock hours this week from shifts the generator keeps. */
  keptHours: number;
  /** Per day key: the reason the whole day is out, if it is. */
  dayBlocked: Map<string, string>;
  /** Per day key: blocked parts of the day. */
  blocked: Map<string, BlockedTime[]>;
  /** Per day key: windows the person may work. */
  allowed: Map<string, [number, number][]>;
};

export type GeneratorContext = {
  companyId: string;
  teamId: string;
  timezone: string;
  weekStarts: string;
  weekStartKey: string;
  weekStart: Date;
  weekEnd: Date;
  dayKeys: string[];
  /** Days the generator fills (not closed, not locked, not past). */
  openDayKeys: string[];
  skippedDays: { dayKey: string; reason: string }[];
  template: HoursTemplateView | null;
  mealRules: MealRules | null;
  overtimeRules: OvertimeRules | null;
  minorRules: MinorRules | null;
  fairWorkweek: FairWorkweekRules;
  lengths: ShiftLengthRules;
  jobs: { id: string; name: string; rate: number | null }[];
  shapes: { id: string; name: string; startSlot: number; endSlot: number }[];
  employees: EmployeeContext[];
  unavailability: UnavailableEntry[];
  requests: ScheduleRequestView[];
  kept: KeptShift[];
  /** Unpublished generated drafts this run replaces. */
  replaceIds: string[];
  /** Staffing need per day key and job, before kept shifts are counted. */
  needs: Map<string, Record<string, number[]>>;
  /** Need still open after kept shifts: what the solver tries to fill. */
  openNeeds: Map<string, Record<string, number[]>>;
  input: SolverInput;
};

function decimal(value: unknown) {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Remove [a, b) from every window. */
function subtract(windows: [number, number][], a: number, b: number) {
  const next: [number, number][] = [];
  for (const [start, end] of windows) {
    if (b <= start || a >= end) {
      next.push([start, end]);
      continue;
    }
    if (a > start) next.push([start, a]);
    if (b < end) next.push([b, end]);
  }
  return next;
}

function clockLabel(instant: Date, timezone: string) {
  return formatInTimeZone(instant, timezone, "EEE h:mm a");
}

export async function buildGeneratorContext(
  companyId: string,
  teamId: string,
  weekStartKeyRaw: string,
): Promise<GeneratorContext> {
  const team = await prisma.team.findFirst({
    where: { id: teamId, companyId },
    include: {
      jobs: {
        where: { archived: false },
        orderBy: { name: "asc" },
        include: { staffing: true },
      },
      workers: { select: { userId: true } },
      company: {
        include: {
          hoursTemplate: { include: { days: true } },
          shiftShapes: { orderBy: { startSlot: "asc" } },
        },
      },
    },
  });
  if (!team) throw new ActionError("Team not found.");
  const company = team.company;
  const timezone = company.defaultTimezone || "UTC";
  const weekStarts = company.defaultDayWeekStarts;
  if (!isDateKey(weekStartKeyRaw)) throw new ActionError("Choose a week to generate.");
  const weekStartKey = workweekStartKey(weekStartKeyRaw, weekStarts);
  const weekStart = zonedDayStart(weekStartKey, timezone);
  const weekEnd = zonedDayStart(addDateKey(weekStartKey, 7), timezone);
  const dayKeys = Array.from({ length: 7 }, (_, index) => addDateKey(weekStartKey, index));

  const template = company.hoursTemplate ? toHoursTemplateView(company.hoursTemplate) : null;
  const mealRules = parseMealRules(company.mealRules);
  const overtimeRules = parseOvertimeRules(company.overtimeRules);
  const minorRules = parseMinorRules(company.minorRules);
  const fairWorkweek = parseFairWorkweekRules(company.fairWorkweekRules);
  const lengths = parseShiftLengthRules(company.shiftLengthRules);
  const restSlots = fairWorkweek.enabled ? Math.round(fairWorkweek.minRestHours * HOUR_SLOTS) : 0;

  // Which days are filled.
  const today = zonedTodayKey(timezone);
  const skippedDays: { dayKey: string; reason: string }[] = [];
  const openDayKeys: string[] = [];
  for (const dayKey of dayKeys) {
    const hours = hoursForDateKey(template, dayKey);
    if (dayKey < today) skippedDays.push({ dayKey, reason: "in the past" });
    else if (company.lockHistoricalSchedule && dayKey <= today) skippedDays.push({ dayKey, reason: "locked" });
    else if (hours?.closed) skippedDays.push({ dayKey, reason: "closed" });
    else openDayKeys.push(dayKey);
  }
  const frozen = new Set(skippedDays.filter((day) => day.reason !== "closed").map((day) => day.dayKey));

  // People who can work this team's jobs: team members, and people on loan here.
  const teamJobIds = team.jobs.map((job) => job.id);
  const loans = await prisma.employeeLoan.findMany({
    where: { companyId, active: true },
    select: { userId: true },
  });
  const candidateIds = [...new Set([...team.workers.map((worker) => worker.userId), ...loans.map((loan) => loan.userId)])];
  const users = candidateIds.length
    ? await prisma.user.findMany({
        where: { id: { in: candidateIds } },
        select: {
          id: true,
          name: true,
          email: true,
          birthDate: true,
          homeCompanyId: true,
          directoryEntries: {
            select: {
              companyId: true,
              deactivated: true,
              hourlyRate: true,
              mealBreakWaiver: true,
              minWeeklyHours: true,
              maxWeeklyHours: true,
              preferredWeeklyHours: true,
            },
          },
          jobs: {
            where: { jobId: { in: teamJobIds } },
            select: { jobId: true, primary: true },
          },
        },
      })
    : [];
  const memberIds = new Set(team.workers.map((worker) => worker.userId));
  const loanIds = new Set(loans.map((loan) => loan.userId));
  const people = users.filter((user) => {
    const local = user.directoryEntries.find((entry) => entry.companyId === companyId);
    const home = user.directoryEntries.find((entry) => entry.companyId === user.homeCompanyId);
    if (!user.jobs.length) return false;
    if (local) return memberIds.has(user.id) && !local.deactivated;
    return loanIds.has(user.id) && !home?.deactivated;
  });
  const peopleIds = people.map((person) => person.id);

  // Shifts: this team's week, and every shift of these people around the week.
  const reach = 86_400_000;
  const [teamShifts, personShifts, unavailabilityRows, requestRows] = await Promise.all([
    prisma.shift.findMany({
      where: { teamId, start: { gte: weekStart, lt: weekEnd } },
      include: { breaks: true, team: { select: { company: { select: { name: true } } } } },
    }),
    peopleIds.length
      ? prisma.shift.findMany({
          where: {
            userId: { in: peopleIds },
            start: { lt: new Date(weekEnd.getTime() + reach) },
            stop: { gt: new Date(weekStart.getTime() - reach) },
          },
          include: { breaks: true, team: { select: { company: { select: { name: true } } } } },
        })
      : [],
    company.availabilityEnabled && peopleIds.length
      ? prisma.unavailability.findMany({ where: { userId: { in: peopleIds } } })
      : [],
    prisma.scheduleRequest.findMany({
      where: {
        companyId,
        active: true,
        OR: [{ teamId: null }, { teamId }],
        startDate: { lte: new Date(`${addDateKey(weekStartKey, 6)}T00:00:00Z`) },
        endDate: { gte: new Date(`${weekStartKey}T00:00:00Z`) },
      },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const unavailability = unavailabilityRows.flatMap((row) => {
    const entry = toUnavailableEntry(row);
    return entry ? [entry] : [];
  });
  const requests = requestRows.flatMap((row) => {
    const view = toRequestView(row);
    return view ? [view] : [];
  });

  const replaceIds = teamShifts
    .filter((shift) => shift.generatedRunId && !shift.published && !frozen.has(zonedDayKey(shift.start, timezone)))
    .map((shift) => shift.id);
  const replaced = new Set(replaceIds);
  const keptById = new Map<string, KeptShift>();
  for (const shift of [...teamShifts, ...personShifts]) {
    if (replaced.has(shift.id) || keptById.has(shift.id)) continue;
    keptById.set(shift.id, {
      id: shift.id,
      teamId: shift.teamId,
      companyName: shift.team.company.name,
      sameTeam: shift.teamId === teamId,
      userId: shift.userId,
      jobId: shift.jobId,
      published: shift.published,
      start: shift.start.toISOString(),
      stop: shift.stop.toISOString(),
      breaks: shift.breaks.map((item) => ({ start: item.start.toISOString(), stop: item.stop.toISOString() })),
    });
  }
  const kept = [...keptById.values()];

  // Staffing need per open day, minus what kept shifts on this team cover.
  const needs = new Map<string, Record<string, number[]>>();
  const openNeeds = new Map<string, Record<string, number[]>>();
  for (const dayKey of openDayKeys) {
    const weekday = WEEKDAYS[weekdayIndexOfKey(dayKey)];
    const window = visibleRange(hoursForDateKey(template, dayKey));
    const dayStart = zonedDayStart(dayKey, timezone).getTime();
    const byJob: Record<string, number[]> = {};
    for (const job of team.jobs) {
      const row = Array.from({ length: 24 }, () => 0);
      for (const cell of job.staffing) {
        if (cell.weekday === weekday && cell.hour >= 0 && cell.hour < 24) row[cell.hour] = cell.count;
      }
      for (const request of requests) {
        if (request.kind !== "staffing_change" || request.jobId !== job.id || !requestAppliesOn(request, dayKey)) continue;
        const from = Math.floor((request.params.startSlot ?? 0) / HOUR_SLOTS);
        const to = Math.ceil((request.params.endSlot ?? SLOTS_PER_DAY) / HOUR_SLOTS);
        for (let hour = from; hour < to && hour < 24; hour += 1) row[hour] = Math.max(0, row[hour]! + (request.params.count ?? 0));
      }
      // Only hours fully inside the schedule window can be filled.
      for (let hour = 0; hour < 24; hour += 1) {
        if (hour * HOUR_SLOTS < window.startSlot || (hour + 1) * HOUR_SLOTS > window.endSlot) row[hour] = 0;
      }
      if (row.some((count) => count > 0)) byJob[job.id] = row;
    }
    needs.set(dayKey, byJob);
    const open: Record<string, number[]> = {};
    for (const [jobId, row] of Object.entries(byJob)) {
      const left = row.slice();
      for (const shift of kept) {
        if (!shift.sameTeam || shift.jobId !== jobId) continue;
        const start = Date.parse(shift.start);
        const stop = Date.parse(shift.stop);
        for (let hour = 0; hour < 24; hour += 1) {
          const hourStart = dayStart + hour * HOUR_SLOTS * SLOT_MS;
          if (start <= hourStart && stop >= hourStart + HOUR_SLOTS * SLOT_MS) left[hour] = Math.max(0, left[hour]! - 1);
        }
      }
      if (left.some((count) => count > 0)) open[jobId] = left;
    }
    openNeeds.set(dayKey, open);
  }

  // People: jobs, limits, and when each may work.
  const jobById = new Map(team.jobs.map((job) => [job.id, job]));
  const employees: EmployeeContext[] = [];
  const solverEmployees: SolverInput["employees"] = [];
  for (const person of people) {
    const local = person.directoryEntries.find((entry) => entry.companyId === companyId);
    const home = person.directoryEntries.find((entry) => entry.companyId === person.homeCompanyId);
    const entry = local ?? home;
    const personRate = decimal(entry?.hourlyRate);
    const jobs = person.jobs.flatMap((row) => {
      const job = jobById.get(row.jobId);
      if (!job) return [];
      return [{ id: job.id, name: job.name, primary: row.primary, rate: resolvePayRate(personRate, decimal(job.hourlyRate)) }];
    });
    if (!jobs.length) continue;

    const mine = kept.filter((shift) => shift.userId === person.id);
    const keptMs = mine
      .filter((shift) => {
        const start = Date.parse(shift.start);
        return start >= weekStart.getTime() && start < weekEnd.getTime();
      })
      .reduce((sum, shift) => sum + onClockMs(shift), 0);
    let minHours = decimal(entry?.minWeeklyHours);
    let preferredHours = decimal(entry?.preferredWeeklyHours);
    let maxHours = decimal(entry?.maxWeeklyHours);
    for (const request of requests) {
      if (request.userId !== person.id || request.params.hours == null) continue;
      if (request.kind === "max_hours") maxHours = maxHours == null ? request.params.hours : Math.min(maxHours, request.params.hours);
      if (request.kind === "min_hours") minHours = request.params.hours;
    }
    if (preferredHours != null && maxHours != null) preferredHours = Math.min(preferredHours, maxHours);
    if (minHours != null && maxHours != null) minHours = Math.min(minHours, maxHours);

    const context: EmployeeContext = {
      id: person.id,
      name: person.name || person.email,
      birthDate: person.birthDate,
      mealBreakWaiver: Boolean(entry?.mealBreakWaiver),
      jobs,
      minHours,
      preferredHours,
      maxHours,
      // A person's own minimum wins over the company target.
      targetHours:
        preferredHours == null && lengths.weeklyTargetHours != null
          ? Math.max(lengths.weeklyTargetHours, minHours ?? 0)
          : null,
      keptHours: keptMs / 3_600_000,
      dayBlocked: new Map(),
      blocked: new Map(),
      allowed: new Map(),
    };
    const solverDays: SolverInput["employees"][number]["days"] = [];
    let minorWeekly: number | null = null;

    for (const dayKey of openDayKeys) {
      const dayStart = zonedDayStart(dayKey, timezone).getTime();
      const nextStart = zonedDayStart(addDateKey(dayKey, 1), timezone).getTime();
      const busy = mine.find((shift) => zonedDayKey(new Date(shift.start), timezone) === dayKey);
      if (busy) {
        context.dayBlocked.set(
          dayKey,
          busy.sameTeam
            ? `already scheduled ${formatInTimeZone(new Date(busy.start), timezone, "h:mm a")}–${formatInTimeZone(new Date(busy.stop), timezone, "h:mm a")}`
            : `already working at ${busy.companyName} that day`,
        );
        continue;
      }
      const minor = minorDayLimits(person.birthDate, dayKey, minorRules, { timezone, weekStart, weekEnd });
      if (minor?.blocked) {
        context.dayBlocked.set(dayKey, `${minor.reason}, too young to schedule`);
        continue;
      }
      const window = visibleRange(hoursForDateKey(template, dayKey));
      let allowed: [number, number][] = [[window.startSlot, Math.min(window.endSlot, SLOTS_PER_DAY)]];
      const blocked: BlockedTime[] = [];
      const block = (a: number, b: number, reason: string) => {
        const from = Math.max(0, a);
        const to = Math.min(SLOTS_PER_DAY, b);
        if (to <= from) return;
        allowed = subtract(allowed, from, to);
        blocked.push({ startSlot: from, endSlot: to, reason });
      };
      if (minor) {
        minorWeekly = minor.weeklyHours;
        block(0, Math.ceil(minor.earliestStartMinutes / SLOT_MINUTES), `a minor, may not start before ${formatSlot(Math.ceil(minor.earliestStartMinutes / SLOT_MINUTES))}`);
        block(Math.floor(minor.latestEndMinutes / SLOT_MINUTES), SLOTS_PER_DAY, `a minor, must finish by ${formatSlot(Math.floor(minor.latestEndMinutes / SLOT_MINUTES))}`);
      }
      for (const item of unavailableWindows(unavailability, person.id, dayKey)) {
        block(Math.floor(item.startMinutes / SLOT_MINUTES), Math.ceil(item.endMinutes / SLOT_MINUTES), item.label);
      }
      for (const request of requests) {
        if (request.kind !== "unavailable" || request.userId !== person.id || !requestAppliesOn(request, dayKey)) continue;
        block(request.params.startSlot ?? 0, request.params.endSlot ?? SLOTS_PER_DAY, `asked off (${request.summary})`);
      }
      // Rest after shifts that end before this day, and before ones that start after it.
      for (const shift of mine) {
        const start = Date.parse(shift.start);
        const stop = Date.parse(shift.stop);
        if (start < dayStart) {
          const earliest = Math.ceil((stop - dayStart) / SLOT_MS) + restSlots;
          if (earliest > 0) {
            block(0, earliest, restSlots ? `needs ${fairWorkweek.minRestHours}h rest after the shift ending ${clockLabel(new Date(stop), timezone)}` : `still on the shift ending ${clockLabel(new Date(stop), timezone)}`);
          }
        } else if (start >= nextStart) {
          const latest = Math.floor((start - dayStart) / SLOT_MS) - restSlots;
          if (latest < SLOTS_PER_DAY) {
            block(latest, SLOTS_PER_DAY, `needs ${fairWorkweek.minRestHours}h rest before the shift starting ${clockLabel(new Date(start), timezone)}`);
          }
        }
      }
      context.blocked.set(dayKey, blocked);
      let maxShift = Math.round(lengths.maxHours * HOUR_SLOTS);
      if (minor) maxShift = Math.min(maxShift, Math.floor(minor.dailyHours * HOUR_SLOTS));
      allowed = allowed.filter(([a, b]) => b - a >= Math.round(lengths.minHours * HOUR_SLOTS));
      if (!allowed.length) {
        context.dayBlocked.set(dayKey, blocked.map((item) => item.reason).join("; ") || "no time left to work that day");
        continue;
      }
      context.allowed.set(dayKey, allowed);
      solverDays.push({ index: dayKeys.indexOf(dayKey), allowed, maxShiftSlots: maxShift });
    }

    if (minorWeekly != null) maxHours = maxHours == null ? minorWeekly : Math.min(maxHours, minorWeekly);
    context.maxHours = maxHours;
    employees.push(context);

    const fixed: SolverInput["employees"][number]["fixed"] = [];
    for (const request of requests) {
      if (request.kind !== "fixed_shift" || request.userId !== person.id) continue;
      if (request.params.startSlot == null || request.params.endSlot == null) continue;
      for (const dayKey of openDayKeys) {
        if (!requestAppliesOn(request, dayKey) || !context.allowed.has(dayKey)) continue;
        const jobId = request.jobId && jobs.some((job) => job.id === request.jobId) ? request.jobId : null;
        fixed.push({ dayIndex: dayKeys.indexOf(dayKey), startSlot: request.params.startSlot, endSlot: request.params.endSlot, jobId });
      }
    }

    const toSlots = (hours: number | null) => (hours == null ? null : Math.round(hours * HOUR_SLOTS));
    solverEmployees.push({
      id: person.id,
      jobs: jobs.map((job) => ({ id: job.id, primary: job.primary, rateCents: job.rate == null ? null : Math.round(job.rate * 100) })),
      fixedSlots: Math.round(context.keptHours * HOUR_SLOTS),
      minSlots: toSlots(minHours),
      prefSlots: toSlots(preferredHours),
      maxSlots: toSlots(maxHours),
      targetSlots: toSlots(context.targetHours),
      days: solverDays,
      fixed,
    });
  }

  const mealDeductions: [number, number][] = [];
  if (mealRules?.enabled) {
    mealDeductions.push([Math.round(mealRules.firstAfterHours * HOUR_SLOTS), Math.ceil(mealRules.firstMinutes / SLOT_MINUTES)]);
    mealDeductions.push([Math.round(mealRules.secondAfterHours * HOUR_SLOTS), Math.ceil(mealRules.secondMinutes / SLOT_MINUTES)]);
  }

  const shapes = company.shiftShapes
    .filter((shape) => !shape.jobIds.length || shape.jobIds.some((id) => jobById.has(id)))
    .map((shape) => ({ id: shape.id, name: shape.name, startSlot: shape.startSlot, endSlot: shape.endSlot, jobIds: shape.jobIds, weekdays: shape.weekdays }));

  const input: SolverInput = {
    days: openDayKeys.map((dayKey) => ({ index: dayKeys.indexOf(dayKey), dayKey, needs: openNeeds.get(dayKey) ?? {} })),
    shapes: shapes.map((shape) => ({
      id: shape.id,
      name: shape.name,
      startSlot: shape.startSlot,
      endSlot: shape.endSlot,
      jobIds: shape.jobIds,
      dayIndexes: shape.weekdays.length
        ? dayKeys.flatMap((dayKey, index) => (shape.weekdays.includes(WEEKDAYS[weekdayIndexOfKey(dayKey)]!) ? [index] : []))
        : null,
    })),
    minShiftSlots: Math.round(lengths.minHours * HOUR_SLOTS),
    maxShiftSlots: Math.round(lengths.maxHours * HOUR_SLOTS),
    preferredShiftSlots: lengths.preferredMaxHours == null ? null : Math.round(lengths.preferredMaxHours * HOUR_SLOTS),
    mealDeductions,
    overtime: {
      enabled: Boolean(overtimeRules?.enabled),
      dailyAfterSlots: Math.round((overtimeRules?.dailyAfterHours ?? 8) * HOUR_SLOTS),
      weeklyAfterSlots: Math.round((overtimeRules?.weeklyAfterHours ?? 40) * HOUR_SLOTS),
    },
    minRestSlots: restSlots,
    employees: solverEmployees,
    timeLimitSeconds: 20,
  };

  return {
    companyId,
    teamId,
    timezone,
    weekStarts,
    weekStartKey,
    weekStart,
    weekEnd,
    dayKeys,
    openDayKeys,
    skippedDays,
    template,
    mealRules,
    overtimeRules,
    minorRules,
    fairWorkweek,
    lengths,
    jobs: team.jobs.map((job) => ({ id: job.id, name: job.name, rate: decimal(job.hourlyRate) })),
    shapes: shapes.map((shape) => ({ id: shape.id, name: shape.name, startSlot: shape.startSlot, endSlot: shape.endSlot })),
    employees,
    unavailability,
    requests,
    kept,
    replaceIds,
    needs,
    openNeeds,
    input,
  };
}
