import {
  addDateKey,
  zonedDayKey,
  zonedDayStart,
} from "@/lib/scheduling/zoned";

export const CALENDAR_VIEWS = ["week", "day"] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

export function parseView(value?: string): CalendarView {
  return value === "day" ? "day" : "week";
}

/** Move one day or one week in the company zone. */
export function stepDate(view: CalendarView, date: Date, direction: -1 | 1, timezone: string) {
  const days = view === "day" ? direction : direction * 7;
  return zonedDayStart(addDateKey(zonedDayKey(date, timezone), days), timezone);
}

/** The `?date=` value for a day: its company-zone `yyyy-MM-dd`. */
export function dateParam(date: Date, timezone: string) {
  return zonedDayKey(date, timezone);
}
