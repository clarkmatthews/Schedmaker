import { formatInTimeZone } from "date-fns-tz";
import { onClockMs } from "@/lib/scheduling/totals";
import { formatSlot } from "@/lib/scheduling/time-grid";
import type { GeneratorContext } from "@/lib/generator/input";
import type { PlannedShift } from "@/lib/generator/output";

/**
 * "Why this shift?" facts, computed by code when the shift is generated. The
 * AI explanation is written only from these lines. No pay amounts.
 */
export type ShiftFacts = {
  lines: string[];
  ai?: string;
};

function hours(value: number) {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function onClockHours(shift: PlannedShift) {
  return (
    onClockMs({
      start: shift.start.toISOString(),
      stop: shift.stop.toISOString(),
      breaks: shift.breaks.map((item) => ({ start: item.start.toISOString(), stop: item.stop.toISOString() })),
    }) / 3_600_000
  );
}

export function buildShiftFacts(ctx: GeneratorContext, shifts: PlannedShift[]) {
  const facts: Record<string, ShiftFacts> = {};
  const weekHours = new Map<string, number>();
  for (const employee of ctx.employees) weekHours.set(employee.id, employee.keptHours);
  for (const shift of shifts) {
    if (shift.userId) weekHours.set(shift.userId, (weekHours.get(shift.userId) ?? 0) + onClockHours(shift));
  }
  const jobName = new Map(ctx.jobs.map((job) => [job.id, job.name]));
  const shapeName = new Map(ctx.shapes.map((shape) => [shape.id, shape.name]));

  for (const shift of shifts) {
    const job = jobName.get(shift.jobId) ?? "this job";
    const when = `${formatInTimeZone(shift.start, ctx.timezone, "EEEE")} ${formatSlot(shift.startSlot)}–${formatSlot(shift.endSlot)}`;
    const lines: string[] = [];
    const need = ctx.needs.get(shift.dayKey)?.[shift.jobId];
    const firstHour = Math.ceil(shift.startSlot / 4);
    const lastHour = Math.floor(shift.endSlot / 4);
    const neededHours = need ? need.slice(firstHour, lastHour).filter((count) => count > 0).length : 0;
    const peak = need ? Math.max(0, ...need.slice(firstHour, lastHour)) : 0;

    if (!shift.userId) {
      lines.push(`${job} ${when}: staffing needs ${peak} ${job} at the busiest hour here, and nobody who can work ${job} was free for this block.`);
      facts[shift.id] = { lines };
      continue;
    }

    const employee = ctx.employees.find((item) => item.id === shift.userId)!;
    lines.push(`${employee.name} works ${job}, ${when}.`);
    if (shift.fixed) lines.push(`A manager asked for this shift.`);
    if (neededHours) {
      lines.push(
        `The staffing need for ${job} covers ${neededHours} of these hours (up to ${peak} at once).`,
      );
    }
    lines.push(
      shift.shapeId && shapeName.has(shift.shapeId)
        ? `These are the times of the "${shapeName.get(shift.shapeId)}" shift shape.`
        : ctx.shapes.length
          ? `No saved shift shape fit, so the times follow the staffing need.`
          : `The times follow the staffing need (no shift shapes are saved).`,
    );
    const preferredLength = ctx.lengths.preferredMaxHours;
    if (preferredLength != null && onClockHours(shift) > preferredLength + 1e-6) {
      lines.push(
        `At ${hours(onClockHours(shift))} hours on the clock this is longer than the preferred ${hours(preferredLength)} hours; a shorter shift would have left part of the need uncovered.`,
      );
    }
    const ownJob = employee.jobs.find((item) => item.id === shift.jobId);
    lines.push(
      ownJob?.primary
        ? `${job} is ${employee.name}'s primary job.`
        : `${job} is one of ${employee.name}'s jobs, but not the primary one.`,
    );
    const total = weekHours.get(employee.id) ?? 0;
    const limits = [
      employee.preferredHours != null ? `preferred ${hours(employee.preferredHours)}` : null,
      employee.minHours != null ? `minimum ${hours(employee.minHours)}` : null,
      employee.maxHours != null ? `maximum ${hours(employee.maxHours)}` : null,
      employee.targetHours != null ? `company target ${hours(employee.targetHours)}` : null,
    ].filter(Boolean);
    lines.push(
      `With this shift ${employee.name} has ${hours(total)} hours this week${limits.length ? ` (${limits.join(", ")})` : " (no weekly limits set)"}.`,
    );

    // Everyone else who does this job, and why they did not get it.
    const others: string[] = [];
    for (const other of ctx.employees) {
      if (other.id === employee.id || !other.jobs.some((item) => item.id === shift.jobId)) continue;
      others.push(`${other.name}: ${whyNot(ctx, other, shift, shifts, weekHours.get(other.id) ?? 0)}.`);
    }
    if (others.length) {
      lines.push(`Others who work ${job}:`);
      lines.push(...others.slice(0, 8).map((line) => `- ${line}`));
      if (others.length > 8) lines.push(`- and ${others.length - 8} more.`);
    } else {
      lines.push(`Nobody else on this team works ${job}.`);
    }
    if (shift.warnings.length) {
      lines.push(`Warning marks: ${shift.warnings.map((warning) => warning.message).join(" ")}`);
    }
    facts[shift.id] = { lines };
  }
  return facts;
}

function whyNot(
  ctx: GeneratorContext,
  other: GeneratorContext["employees"][number],
  shift: PlannedShift,
  shifts: PlannedShift[],
  otherHours: number,
) {
  const dayReason = other.dayBlocked.get(shift.dayKey);
  if (dayReason) return dayReason;
  const same = shifts.find((item) => item.userId === other.id && item.dayKey === shift.dayKey);
  if (same) {
    return `already scheduled ${formatSlot(same.startSlot)}–${formatSlot(same.endSlot)} that day (one shift a day)`;
  }
  const blocked = (other.blocked.get(shift.dayKey) ?? []).find(
    (item) => item.startSlot < shift.endSlot && item.endSlot > shift.startSlot,
  );
  if (blocked) return blocked.reason;
  const allowed = other.allowed.get(shift.dayKey) ?? [];
  if (!allowed.some(([start, end]) => shift.startSlot >= start && shift.endSlot <= end)) {
    return "cannot work those hours";
  }
  const length = onClockHours(shift);
  if (other.maxHours != null && otherHours + length > other.maxHours + 1e-6) {
    return `would go over their ${hours(other.maxHours)}-hour weekly maximum (${hours(otherHours)} hours already)`;
  }
  const primary = other.jobs.find((item) => item.id === shift.jobId)?.primary;
  if (!primary) return `available, but this is not their primary job`;
  if (other.preferredHours != null && otherHours >= other.preferredHours - 1e-6) {
    return `available, but already at ${hours(otherHours)} of their preferred ${hours(other.preferredHours)} hours`;
  }
  return `available (${hours(otherHours)} hours this week); the generator balanced hours, overtime and cost across the week`;
}
