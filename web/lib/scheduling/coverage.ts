import { zonedDayKey, zonedSlotInstant } from "@/lib/scheduling/zoned";

/** Staffing need for one job on the days being shown: day key → 24 hourly counts. */
export type StaffingRow = {
  jobId: string;
  name: string;
  color: string;
  byDay: Record<string, number[]>;
};

type Timed = { start: string; stop: string; jobId: string | null; userId: string | null; external?: boolean };

/**
 * People scheduled in a job for each hour of a company-zone day. A shift
 * counts for an hour when it covers the whole hour, the same rule the schedule
 * generator uses. Unassigned shifts do not count.
 */
export function hourlyCoverage(shifts: Timed[], jobId: string, dayKey: string, timezone: string) {
  const counts = Array.from({ length: 24 }, () => 0);
  const mine = shifts.filter(
    (shift) => !shift.external && shift.userId && shift.jobId === jobId,
  );
  if (!mine.length) return counts;
  for (let hour = 0; hour < 24; hour += 1) {
    const start = zonedSlotInstant(dayKey, hour * 4, timezone).getTime();
    const end = zonedSlotInstant(dayKey, hour * 4 + 4, timezone).getTime();
    for (const shift of mine) {
      if (Date.parse(shift.start) <= start && Date.parse(shift.stop) >= end) counts[hour] += 1;
    }
  }
  return counts;
}

/** Needed and covered person-hours for one job on one day. */
export function dayCoverage(need: number[] | undefined, scheduled: number[]) {
  let needed = 0;
  let covered = 0;
  for (let hour = 0; hour < 24; hour += 1) {
    const count = need?.[hour] ?? 0;
    needed += count;
    covered += Math.min(count, scheduled[hour] ?? 0);
  }
  return { needed, covered, short: needed - covered };
}

export function dayKeyOf(day: Date, timezone: string) {
  return zonedDayKey(day, timezone);
}
