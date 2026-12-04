import { addDateKey, weekdayIndexOfKey } from "@/lib/scheduling/zoned";
import { formatSlot } from "@/lib/scheduling/time-grid";
import { WEEKDAY_NAMES, formatDateKey } from "@/lib/scheduling/availability";

/**
 * Scheduling requests the generator follows, confirmed by a manager. They come
 * from the AI request box; code, not the model, checks and stores them.
 */

export const REQUEST_KINDS = [
  "unavailable",
  "max_hours",
  "min_hours",
  "fixed_shift",
  "staffing_change",
] as const;

export type RequestKind = (typeof REQUEST_KINDS)[number];

export type RequestParams = {
  /** 0 = Sunday … 6 = Saturday. Empty or missing = every day in the range. */
  weekdays?: number[];
  /** 15-minute slots from midnight. Missing = all day. */
  startSlot?: number;
  endSlot?: number;
  /** Weekly hours for max_hours / min_hours. */
  hours?: number;
  /** Extra people for staffing_change (negative for fewer). */
  count?: number;
};

export type ScheduleRequestView = {
  id: string;
  kind: RequestKind;
  userId: string | null;
  jobId: string | null;
  teamId: string | null;
  params: RequestParams;
  startDate: string;
  endDate: string;
  summary: string;
  sourceText: string;
};

export function isRequestKind(value: string): value is RequestKind {
  return (REQUEST_KINDS as readonly string[]).includes(value);
}

export function parseRequestParams(value: unknown): RequestParams {
  if (!value || typeof value !== "object") return {};
  const raw = value as Record<string, unknown>;
  const int = (input: unknown, min: number, max: number) => {
    const n = Number(input);
    return input == null || !Number.isFinite(n) ? undefined : Math.min(Math.max(Math.round(n), min), max);
  };
  const weekdays = Array.isArray(raw.weekdays)
    ? [...new Set(raw.weekdays.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))]
    : undefined;
  const hours = Number(raw.hours);
  return {
    weekdays: weekdays?.length ? weekdays : undefined,
    startSlot: int(raw.startSlot, 0, 95),
    endSlot: int(raw.endSlot, 1, 96),
    hours: raw.hours == null || !Number.isFinite(hours) ? undefined : Math.min(Math.max(hours, 0), 80),
    count: int(raw.count, -20, 20),
  };
}

export function toRequestView(row: {
  id: string;
  kind: string;
  userId: string | null;
  jobId: string | null;
  teamId: string | null;
  params: unknown;
  startDate: Date;
  endDate: Date;
  summary: string;
  sourceText: string;
}): ScheduleRequestView | null {
  if (!isRequestKind(row.kind)) return null;
  return {
    id: row.id,
    kind: row.kind,
    userId: row.userId,
    jobId: row.jobId,
    teamId: row.teamId,
    params: parseRequestParams(row.params),
    startDate: row.startDate.toISOString().slice(0, 10),
    endDate: row.endDate.toISOString().slice(0, 10),
    summary: row.summary,
    sourceText: row.sourceText,
  };
}

/** Whether the request covers this calendar day. */
export function requestAppliesOn(request: Pick<ScheduleRequestView, "startDate" | "endDate" | "params">, dateKey: string) {
  if (dateKey < request.startDate || dateKey > request.endDate) return false;
  const weekdays = request.params.weekdays;
  return !weekdays?.length || weekdays.includes(weekdayIndexOfKey(dateKey));
}

/** Whether the request covers any day of the week starting at `weekStartKey`. */
export function requestTouchesWeek(request: Pick<ScheduleRequestView, "startDate" | "endDate" | "params">, weekStartKey: string) {
  for (let index = 0; index < 7; index += 1) {
    if (requestAppliesOn(request, addDateKey(weekStartKey, index))) return true;
  }
  return false;
}

function timesLabel(params: RequestParams) {
  if (params.startSlot == null || params.endSlot == null) return "all day";
  return `${formatSlot(params.startSlot)}–${formatSlot(params.endSlot)}`;
}

function datesLabel(startDate: string, endDate: string, weekdays?: number[]) {
  const range =
    startDate === endDate
      ? formatDateKey(startDate)
      : `${formatDateKey(startDate)} – ${formatDateKey(endDate)}`;
  if (!weekdays?.length) return range;
  const names = weekdays
    .slice()
    .sort()
    .map((day) => `${WEEKDAY_NAMES[day]}s`)
    .join(", ");
  return `${names}, ${range}`;
}

function hoursLabel(hours: number | undefined) {
  if (hours == null) return "?";
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
}

/** The plain confirmation line a manager reads before saving. Written by code. */
export function describeRequest(
  request: {
    kind: RequestKind;
    params: RequestParams;
    startDate: string;
    endDate: string;
  },
  names: { person?: string | null; job?: string | null },
) {
  const person = names.person ?? "Someone";
  const job = names.job ?? "any job";
  const when = datesLabel(request.startDate, request.endDate, request.params.weekdays);
  switch (request.kind) {
    case "unavailable":
      return `${person}: cannot work ${timesLabel(request.params)}, ${when}.`;
    case "max_hours":
      return `${person}: at most ${hoursLabel(request.params.hours)} hours a week, ${when}.`;
    case "min_hours":
      return `${person}: at least ${hoursLabel(request.params.hours)} hours a week, ${when}.`;
    case "fixed_shift":
      return `${person}: schedule ${timesLabel(request.params)} as ${job}, ${when}.`;
    case "staffing_change": {
      const count = request.params.count ?? 0;
      const change = count >= 0 ? `${count} more` : `${Math.abs(count)} fewer`;
      return `${change} ${job} ${timesLabel(request.params)}, ${when}.`;
    }
  }
}
