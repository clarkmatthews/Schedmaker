import { randomUUID } from "node:crypto";
import { formatInTimeZone } from "date-fns-tz";
import { validateShiftTimes } from "@/lib/shifts";
import { assertShiftWithinHours } from "@/lib/scheduling/hours";
import { evaluateMealWarnings, mealBreaksFor, type ShiftWarning } from "@/lib/scheduling/labor-rules";
import { evaluateMinorWarnings } from "@/lib/scheduling/minor-rules";
import { evaluateAvailabilityWarnings } from "@/lib/scheduling/availability";
import { evaluateRestWarnings, evaluateWeeklyMaxWarning } from "@/lib/scheduling/generator-rules";
import { onClockMs } from "@/lib/scheduling/totals";
import { SLOT_MINUTES } from "@/lib/scheduling/time-grid";
import { zonedSlotInstant } from "@/lib/scheduling/zoned";
import type { GeneratorContext } from "@/lib/generator/input";
import type { SolverResult } from "@/lib/generator/client";

export type PlannedShift = {
  id: string;
  userId: string | null;
  jobId: string;
  dayKey: string;
  startSlot: number;
  endSlot: number;
  start: Date;
  stop: Date;
  breaks: { start: Date; stop: Date }[];
  shapeId: string | null;
  fixed: boolean;
  warnings: ShiftWarning[];
};

export type RunSummary = {
  status: string;
  assignedCount: number;
  unassignedCount: number;
  assignedHours: number;
  unfilledHours: number;
  estimatedLabor: number | null;
  replacedCount: number;
  keptCount: number;
  solveMs: number | null;
  skippedDays: { dayKey: string; reason: string }[];
  /** Rule checks that failed; those shifts were saved as Unassigned. Expected empty. */
  failures: string[];
  /** Warning marks on generated shifts (same checks as the calendar). */
  warnings: string[];
  noStaffing: boolean;
  noPeople: boolean;
  /** Where the generator went past a soft goal (shift length, weekly target). */
  softNotes?: string[];
};

function iso(shift: { start: Date; stop: Date; breaks: { start: Date; stop: Date }[] }) {
  return {
    start: shift.start.toISOString(),
    stop: shift.stop.toISOString(),
    breaks: shift.breaks.map((item) => ({ start: item.start.toISOString(), stop: item.stop.toISOString() })),
  };
}

function plan(
  ctx: GeneratorContext,
  row: { dayIndex: number; startSlot: number; endSlot: number; jobId: string },
  userId: string | null,
  shapeId: string | null,
  fixed: boolean,
): PlannedShift | null {
  const dayKey = ctx.dayKeys[row.dayIndex];
  if (!dayKey) return null;
  const start = zonedSlotInstant(dayKey, row.startSlot, ctx.timezone);
  const stop = zonedSlotInstant(dayKey, row.endSlot, ctx.timezone);
  const minutes = (row.endSlot - row.startSlot) * SLOT_MINUTES;
  const breaks = mealBreaksFor(minutes, ctx.mealRules).map((item) => ({
    start: new Date(start.getTime() + item.offsetMinutes * 60_000),
    stop: new Date(start.getTime() + (item.offsetMinutes + item.durationMinutes) * 60_000),
  }));
  return {
    id: randomUUID(),
    userId,
    jobId: row.jobId,
    dayKey,
    startSlot: row.startSlot,
    endSlot: row.endSlot,
    start,
    stop,
    breaks,
    shapeId,
    fixed,
    warnings: [],
  };
}

/**
 * The checking layer: turns the solver's answer into shifts and re-runs the
 * same rule code the calendar uses on every one of them. A shift that breaks a
 * hard rule is saved as Unassigned instead and listed in `failures`.
 */
export function checkSolverResult(ctx: GeneratorContext, result: SolverResult) {
  const nameOf = new Map(ctx.employees.map((employee) => [employee.id, employee.name]));
  const jobName = new Map(ctx.jobs.map((job) => [job.id, job.name]));
  const known = new Set(ctx.employees.map((employee) => employee.id));
  const label = (shift: PlannedShift) =>
    `${shift.userId ? nameOf.get(shift.userId) : "Unassigned"}, ${jobName.get(shift.jobId) ?? "job"}, ${formatInTimeZone(shift.start, ctx.timezone, "EEE h:mm a")}–${formatInTimeZone(shift.stop, ctx.timezone, "h:mm a")}`;

  const failures: string[] = [];
  const planned: PlannedShift[] = [];
  for (const row of result.shifts) {
    if (!known.has(row.employeeId) || !jobName.has(row.jobId)) continue;
    const shift = plan(ctx, row, row.employeeId, row.shapeId, row.fixed);
    if (shift) planned.push(shift);
  }
  for (const row of result.unfilled) {
    if (!jobName.has(row.jobId)) continue;
    const shift = plan(ctx, row, null, null, false);
    if (shift) planned.push(shift);
  }

  // Hard rules.
  const keptByUser = new Map<string, { start: number; stop: number }[]>();
  for (const shift of ctx.kept) {
    if (!shift.userId) continue;
    const list = keptByUser.get(shift.userId) ?? [];
    list.push({ start: Date.parse(shift.start), stop: Date.parse(shift.stop) });
    keptByUser.set(shift.userId, list);
  }
  const takenByUser = new Map<string, { start: number; stop: number }[]>();
  for (const shift of planned) {
    try {
      validateShiftTimes(shift.start, shift.stop);
      assertShiftWithinHours(ctx.template, shift.start, shift.stop, ctx.timezone);
      if (shift.userId) {
        const start = shift.start.getTime();
        const stop = shift.stop.getTime();
        const clash = [...(keptByUser.get(shift.userId) ?? []), ...(takenByUser.get(shift.userId) ?? [])].some(
          (other) => other.start < stop && other.stop > start,
        );
        if (clash) throw new Error("overlaps another shift for this person");
        const list = takenByUser.get(shift.userId) ?? [];
        list.push({ start, stop });
        takenByUser.set(shift.userId, list);
      }
    } catch (error) {
      failures.push(`${label(shift)}: ${error instanceof Error ? error.message : "failed a rule check"}`);
      if (!shift.userId) {
        shift.jobId = "";
        continue;
      }
      shift.userId = null;
    }
  }
  const shifts = planned.filter((shift) => shift.jobId);

  // Warning marks, the same ones the calendar shows.
  const inWeek = (start: string) => {
    const time = Date.parse(start);
    return time >= ctx.weekStart.getTime() && time < ctx.weekEnd.getTime();
  };
  const all = [
    ...ctx.kept.map((shift) => ({ id: shift.id, userId: shift.userId, start: shift.start, stop: shift.stop, breaks: shift.breaks })),
    ...shifts.map((shift) => ({ id: shift.id, userId: shift.userId, ...iso(shift) })),
  ];
  const weekShifts = all.filter((shift) => inWeek(shift.start));
  const employeeById = new Map(ctx.employees.map((employee) => [employee.id, employee]));
  const warnings: string[] = [];
  for (const shift of shifts) {
    if (!shift.userId) continue;
    const employee = employeeById.get(shift.userId);
    const item = { id: shift.id, userId: shift.userId, ...iso(shift) };
    shift.warnings = [
      ...evaluateMealWarnings(item, ctx.mealRules, { waivedFirst: employee?.mealBreakWaiver, timezone: ctx.timezone }),
      ...evaluateMinorWarnings(item, weekShifts, ctx.minorRules, {
        birthDate: employee?.birthDate ?? null,
        timezone: ctx.timezone,
        weekStart: ctx.weekStart,
        weekEnd: ctx.weekEnd,
      }),
      ...evaluateAvailabilityWarnings(item, ctx.unavailability, ctx.timezone),
      ...evaluateRestWarnings(
        item,
        all.filter((other) => other.userId === shift.userId),
        ctx.fairWorkweek,
        ctx.timezone,
      ),
    ];
  }
  for (const employee of ctx.employees) {
    const mine = weekShifts.filter((shift) => shift.userId === employee.id);
    const hours = mine.reduce((sum, shift) => sum + onClockMs(shift), 0) / 3_600_000;
    const over = evaluateWeeklyMaxWarning(hours, {
      minWeeklyHours: null,
      maxWeeklyHours: employee.maxHours,
      preferredWeeklyHours: null,
    });
    const last = shifts.filter((shift) => shift.userId === employee.id).at(-1);
    if (over.length && last) last.warnings.push(...over);
  }
  for (const shift of shifts) {
    for (const warning of shift.warnings) warnings.push(`${label(shift)}: ${warning.message}`);
  }

  // Totals.
  const rateOf = (shift: PlannedShift) =>
    ctx.employees.find((employee) => employee.id === shift.userId)?.jobs.find((job) => job.id === shift.jobId)?.rate ?? null;
  let labor = 0;
  let anyRate = false;
  let assignedMs = 0;
  let unfilledMs = 0;
  for (const shift of shifts) {
    const ms = onClockMs(iso(shift));
    if (!shift.userId) {
      unfilledMs += ms;
      continue;
    }
    assignedMs += ms;
    const rate = rateOf(shift);
    if (rate) {
      anyRate = true;
      labor += (ms / 3_600_000) * rate;
    }
  }
  const round = (value: number) => Math.round(value * 100) / 100;
  const softNotes: string[] = [];
  const preferredLength = ctx.lengths.preferredMaxHours;
  if (preferredLength != null) {
    const long = shifts.filter((shift) => shift.userId && onClockMs(iso(shift)) / 3_600_000 > preferredLength + 1e-6);
    if (long.length) {
      softNotes.push(
        `${long.length} shift${long.length === 1 ? " is" : "s are"} longer than the preferred ${preferredLength} hours, to cover staffing needs nobody else could.`,
      );
    }
  }
  for (const employee of ctx.employees) {
    if (employee.targetHours == null) continue;
    const hours =
      weekShifts.filter((shift) => shift.userId === employee.id).reduce((sum, shift) => sum + onClockMs(shift), 0) / 3_600_000;
    if (hours > employee.targetHours + 1e-6) {
      softNotes.push(`${employee.name}: ${round(hours)} hours, above the ${employee.targetHours}-hour weekly target.`);
    }
  }
  const summary: RunSummary = {
    status: result.status,
    assignedCount: shifts.filter((shift) => shift.userId).length,
    unassignedCount: shifts.filter((shift) => !shift.userId).length,
    assignedHours: round(assignedMs / 3_600_000),
    unfilledHours: round(unfilledMs / 3_600_000),
    estimatedLabor: anyRate ? round(labor) : null,
    replacedCount: ctx.replaceIds.length,
    keptCount: ctx.kept.filter((shift) => shift.sameTeam && Date.parse(shift.start) >= ctx.weekStart.getTime() && Date.parse(shift.start) < ctx.weekEnd.getTime()).length,
    solveMs: result.solveMs ?? null,
    skippedDays: ctx.skippedDays,
    failures,
    warnings: warnings.slice(0, 30),
    noStaffing: [...ctx.needs.values()].every((byJob) => Object.keys(byJob).length === 0),
    noPeople: ctx.employees.length === 0,
    softNotes,
  };
  return { shifts, summary };
}
