import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { SLOTS_PER_DAY, SLOT_MINUTES } from "@/lib/scheduling/time-grid";

/**
 * Calendar math in the company time zone.
 *
 * A calendar day is a `yyyy-MM-dd` key, or the instant of that day's midnight
 * in the company zone. Every conversion between instants and day keys or
 * 15-minute slots goes through these helpers. They never depend on the
 * server's or the browser's own time zone.
 */

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDateKey(value: string) {
  return DATE_KEY.test(value);
}

export function addDateKey(dateKey: string, days: number) {
  const match = DATE_KEY.exec(dateKey);
  if (!match) return dateKey;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return date.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayIndexOfKey(dateKey: string) {
  const match = DATE_KEY.exec(dateKey);
  if (!match) return 0;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay();
}

/** The company-zone calendar day an instant falls on. */
export function zonedDayKey(instant: Date, timezone: string) {
  return formatInTimeZone(instant, timezone, "yyyy-MM-dd");
}

/** Midnight at the start of `dateKey` in the company zone. */
export function zonedDayStart(dateKey: string, timezone: string) {
  return fromZonedTime(`${dateKey}T00:00:00`, timezone);
}

/** Today's day key in the company zone. */
export function zonedTodayKey(timezone: string, now = new Date()) {
  return zonedDayKey(now, timezone);
}

/**
 * The instant of `slot` (15-minute steps from midnight) on `dateKey` in the
 * company zone. Slots past the end of the day roll into the next day, so slot
 * 96 is midnight at the start of the next day.
 */
export function zonedSlotInstant(dateKey: string, slot: number, timezone: string) {
  const extraDays = Math.floor(slot / SLOTS_PER_DAY);
  const slotInDay = ((slot % SLOTS_PER_DAY) + SLOTS_PER_DAY) % SLOTS_PER_DAY;
  const key = addDateKey(dateKey, extraDays);
  const minutes = slotInDay * SLOT_MINUTES;
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");
  return fromZonedTime(`${key}T${hh}:${mm}:00`, timezone);
}

/** Minutes since company-zone midnight of the instant's own day. */
export function zonedMinutesOfDay(instant: Date, timezone: string) {
  const [hh, mm] = formatInTimeZone(instant, timezone, "HH:mm").split(":").map(Number);
  return (hh ?? 0) * 60 + (mm ?? 0);
}

/** The nearest slot (0–95) of the instant on its own company-zone day. */
export function zonedSlotIndex(instant: Date, timezone: string) {
  const slot = Math.round(zonedMinutesOfDay(instant, timezone) / SLOT_MINUTES);
  return Math.min(Math.max(slot, 0), SLOTS_PER_DAY - 1);
}

/**
 * Start and stop slots of a shift relative to the start's company-zone day. A
 * stop at midnight of the next day is `SLOTS_PER_DAY` (96), not 0.
 */
export function zonedShiftSlots(start: Date, stop: Date, timezone: string) {
  const dayKey = zonedDayKey(start, timezone);
  const startSlot = zonedSlotIndex(start, timezone);
  const stopKey = zonedDayKey(stop, timezone);
  const stopMinutes = zonedMinutesOfDay(stop, timezone);
  const stopSlot =
    stopKey !== dayKey && stopMinutes === 0 && stop.getTime() > start.getTime()
      ? SLOTS_PER_DAY
      : Math.round(stopMinutes / SLOT_MINUTES);
  return { dayKey, startSlot, stopSlot };
}

/** Round an instant to the nearest 15 minutes of the company-zone clock. */
export function zonedSnapToSlot(instant: Date, timezone: string) {
  const dayKey = zonedDayKey(instant, timezone);
  const slot = Math.round(zonedMinutesOfDay(instant, timezone) / SLOT_MINUTES);
  return zonedSlotInstant(dayKey, slot, timezone);
}

/** Seven consecutive company-zone day keys starting at `weekStartKey`. */
export function weekDayKeys(weekStartKey: string, count = 7) {
  return Array.from({ length: count }, (_, index) => addDateKey(weekStartKey, index));
}
