import { WEEKDAYS, type Weekday } from "@/lib/utils";
import {
  addDateKey,
  isDateKey,
  zonedDayKey,
  zonedDayStart,
  zonedTodayKey,
} from "@/lib/scheduling/zoned";

function weekStartIndex(dayWeekStarts: string) {
  const weekday = (WEEKDAYS.includes(dayWeekStarts as Weekday)
    ? dayWeekStarts
    : "monday") as Weekday;
  return WEEKDAYS.indexOf(weekday);
}

/** Calendar date `yyyy-MM-dd` → first day of that workweek (`yyyy-MM-dd`). */
export function workweekStartKey(dateKey: string, dayWeekStarts: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  const startIndex = weekStartIndex(dayWeekStarts);
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  const diff = (date.getUTCDay() - startIndex + 7) % 7;
  date.setUTCDate(date.getUTCDate() - diff);
  return date.toISOString().slice(0, 10);
}

/**
 * The workweek holding `anchor`, as company-zone midnights. `startKey` is the
 * first day of the week as `yyyy-MM-dd`.
 */
export function weekRange(anchor: Date, dayWeekStarts: string, timezone: string) {
  const startKey = workweekStartKey(zonedDayKey(anchor, timezone), dayWeekStarts);
  return {
    startKey,
    start: zonedDayStart(startKey, timezone),
    end: zonedDayStart(addDateKey(startKey, 7), timezone),
  };
}

/** The company-zone calendar day holding `anchor`. */
export function dayRange(anchor: Date, timezone: string) {
  const startKey = zonedDayKey(anchor, timezone);
  return {
    startKey,
    start: zonedDayStart(startKey, timezone),
    end: zonedDayStart(addDateKey(startKey, 1), timezone),
  };
}

/**
 * `?date=yyyy-MM-dd` → company-zone midnight of that day. A missing or bad
 * value means today in the company zone.
 */
export function parseDateParam(value: string | undefined, timezone: string) {
  const key = value && isDateKey(value) ? value : zonedTodayKey(timezone);
  return zonedDayStart(key, timezone);
}
