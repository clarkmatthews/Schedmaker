import { formatInTimeZone } from "date-fns-tz";
import type { ShiftWarning } from "@/lib/scheduling/labor-rules";

/**
 * Settings the schedule generator reads, kept as JSON on Company like the meal,
 * overtime and minor rules. Fair workweek laws differ by city, so they are
 * configured per location and are off by default.
 */

export type ShiftLengthRules = {
  /** Shortest shift the generator may create, in hours. */
  minHours: number;
  /** Longest shift the generator may create, in hours. */
  maxHours: number;
  /**
   * Soft goal: shifts up to this many hours are preferred. Longer ones (up to
   * maxHours) are used only when a staffing need would otherwise go uncovered.
   * Null = no preference.
   */
  preferredMaxHours: number | null;
  /**
   * Soft goal: keep each person at or under this many hours a week. People
   * with their own preferred weekly hours use those instead. Null = none.
   */
  weeklyTargetHours: number | null;
};

export const DEFAULT_SHIFT_LENGTH_RULES: ShiftLengthRules = {
  minHours: 4,
  maxHours: 10,
  preferredMaxHours: 8,
  weeklyTargetHours: 35,
};

export type FairWorkweekRules = {
  enabled: boolean;
  /** Days before the week starts that the schedule should be published. */
  advanceNoticeDays: number;
  /** Minimum hours off between a person's shifts (clopening). 0 = no check. */
  minRestHours: number;
  /** Free text: which ordinance applies, premium pay notes, and so on. */
  notes: string;
};

export const DEFAULT_FAIR_WORKWEEK_RULES: FairWorkweekRules = {
  enabled: false,
  advanceNoticeDays: 14,
  minRestHours: 10,
  notes: "",
};

function asNumber(value: unknown, fallback: number) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

export function parseShiftLengthRules(value: unknown): ShiftLengthRules {
  if (!value || typeof value !== "object") return { ...DEFAULT_SHIFT_LENGTH_RULES };
  const raw = value as Record<string, unknown>;
  const minHours = clamp(asNumber(raw.minHours, DEFAULT_SHIFT_LENGTH_RULES.minHours), 0.25, 23);
  const maxHours = clamp(asNumber(raw.maxHours, DEFAULT_SHIFT_LENGTH_RULES.maxHours), minHours, 23);
  const optional = (value: unknown, fallback: number | null, min: number, max: number) => {
    if (value === undefined) return fallback;
    if (value === null || value === "" || Number(value) <= 0) return null;
    const n = Number(value);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  };
  return {
    minHours,
    maxHours,
    preferredMaxHours: optional(raw.preferredMaxHours, DEFAULT_SHIFT_LENGTH_RULES.preferredMaxHours, minHours, maxHours),
    weeklyTargetHours: optional(raw.weeklyTargetHours, DEFAULT_SHIFT_LENGTH_RULES.weeklyTargetHours, 1, 80),
  };
}

export function parseFairWorkweekRules(value: unknown): FairWorkweekRules {
  if (!value || typeof value !== "object") return { ...DEFAULT_FAIR_WORKWEEK_RULES };
  const raw = value as Record<string, unknown>;
  return {
    enabled: Boolean(raw.enabled),
    advanceNoticeDays: clamp(
      Math.round(asNumber(raw.advanceNoticeDays, DEFAULT_FAIR_WORKWEEK_RULES.advanceNoticeDays)),
      0,
      60,
    ),
    minRestHours: clamp(asNumber(raw.minRestHours, DEFAULT_FAIR_WORKWEEK_RULES.minRestHours), 0, 24),
    notes: typeof raw.notes === "string" ? raw.notes.slice(0, 2000) : "",
  };
}

type Timed = { id: string; start: string; stop: string };

function formatHoursValue(hours: number) {
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

/**
 * Rest between shifts. `others` are the same person's shifts anywhere,
 * including other teams and restaurants. Warns when the gap before or after
 * `shift` is shorter than `minRestHours`. Touching or overlapping shifts are
 * left to the overlap check.
 */
export function evaluateRestWarnings(
  shift: Timed,
  others: Timed[],
  rules: FairWorkweekRules | null,
  timezone: string,
): ShiftWarning[] {
  if (!rules?.enabled || rules.minRestHours <= 0) return [];
  const minMs = rules.minRestHours * 3_600_000;
  const start = Date.parse(shift.start);
  const stop = Date.parse(shift.stop);
  const warnings: ShiftWarning[] = [];
  for (const other of others) {
    if (other.id === shift.id) continue;
    const otherStart = Date.parse(other.start);
    const otherStop = Date.parse(other.stop);
    // A gap before this shift: the other one ended earlier.
    const before = start - otherStop;
    if (before > 0 && before < minMs) {
      warnings.push({
        code: "rest_short_before",
        message: `Only ${formatHoursValue(Math.round((before / 3_600_000) * 100) / 100)}h off after the shift that ends ${formatInTimeZone(new Date(otherStop), timezone, "EEE h:mm a")} (minimum ${formatHoursValue(rules.minRestHours)}h).`,
      });
    }
    // A gap after this shift: the other one starts later.
    const after = otherStart - stop;
    if (after > 0 && after < minMs) {
      warnings.push({
        code: "rest_short_after",
        message: `Only ${formatHoursValue(Math.round((after / 3_600_000) * 100) / 100)}h off before the shift that starts ${formatInTimeZone(new Date(otherStart), timezone, "EEE h:mm a")} (minimum ${formatHoursValue(rules.minRestHours)}h).`,
      });
    }
  }
  return warnings;
}

export type WeeklyHourLimits = {
  minWeeklyHours: number | null;
  maxWeeklyHours: number | null;
  preferredWeeklyHours: number | null;
};

/**
 * Over the person's maximum weekly hours. `weekHours` is the person's total
 * for the workweek across all restaurants. Attach it to the shift that
 * crosses the limit (pass `crossesLimit`) so the mark is not repeated on every
 * shift of the week.
 */
export function evaluateWeeklyMaxWarning(
  weekHours: number,
  limits: WeeklyHourLimits | null,
): ShiftWarning[] {
  const max = limits?.maxWeeklyHours;
  if (max == null || max <= 0 || weekHours <= max + 1e-9) return [];
  return [
    {
      code: "weekly_max_hours",
      message: `Scheduled ${formatHoursValue(Math.round(weekHours * 100) / 100)}h this week, above the ${formatHoursValue(max)}h maximum.`,
    },
  ];
}

/** Whether publishing a week that starts at `weekStart` now is late. */
export function isLatePublish(weekStart: Date, rules: FairWorkweekRules | null, now = new Date()) {
  if (!rules?.enabled || rules.advanceNoticeDays <= 0) return false;
  return weekStart.getTime() - now.getTime() < rules.advanceNoticeDays * 86_400_000;
}
