"use client";

import { parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { cn } from "@/lib/utils";
import { LoanedMark } from "@/components/scheduling/loaned-mark";
import { SHIFT_DRAG_TYPE, type CalendarShift, type ViewBy } from "@/components/scheduling/types";
import { beginShiftDrag, endShiftDrag } from "@/lib/scheduling/shift-drag";

/** "9a", "12:30p": short enough for a week-view card. */
function shortTime(iso: string, timezone: string) {
  return formatInTimeZone(parseISO(iso), timezone, "h:mma")
    .replace(":00", "")
    .replace("AM", "a")
    .replace("PM", "p");
}

/**
 * Where the breaks fall in the shift. A full-height pattern on the day
 * timeline; a thin strip along the bottom of week cards so it never covers
 * the text.
 */
function BreakOverlay({ shift, strip = false }: { shift: CalendarShift; strip?: boolean }) {
  const start = parseISO(shift.start).getTime();
  const duration = parseISO(shift.stop).getTime() - start;
  if (duration <= 0 || shift.breaks.length === 0) return null;

  return (
    <>
      {shift.breaks.map((item) => {
        const left = ((parseISO(item.start).getTime() - start) / duration) * 100;
        const width = ((parseISO(item.stop).getTime() - parseISO(item.start).getTime()) / duration) * 100;
        return (
          <span
            key={item.id}
            className={cn(
              "break-hatch pointer-events-none absolute",
              strip ? "bottom-0 h-1.5" : "top-0 h-full",
            )}
            style={{ left: `${left}%`, width: `${Math.max(width, 4)}%` }}
          />
        );
      })}
    </>
  );
}

export function ShiftCard({
  shift,
  viewBy,
  color,
  timezone,
  compact = false,
  canEdit = true,
  onOpen,
}: {
  shift: CalendarShift;
  viewBy: ViewBy;
  color: string;
  timezone: string;
  compact?: boolean;
  canEdit?: boolean;
  onOpen?: (shift: CalendarShift) => void;
}) {
  const fullLabel = `${formatInTimeZone(parseISO(shift.start), timezone, "h:mm a")}–${formatInTimeZone(parseISO(shift.stop), timezone, "h:mm a")}`;
  const timeLabel = compact
    ? fullLabel
    : `${shortTime(shift.start, timezone)}–${shortTime(shift.stop, timezone)}`;
  const external = Boolean(shift.external);
  const warned = !external && Boolean(shift.warnings?.length);
  const warningIcon = warned ? (
    <span
      className={cn(
        "group/warn inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-red-600 text-[10px] font-bold leading-none text-white ring-1 ring-white",
        compact ? "relative" : "absolute right-1 top-1",
      )}
      title={shift.warnings!.map((item) => item.message).join("\n")}
    >
      !
      <span
        className={cn(
          "pointer-events-none absolute bottom-full z-40 mb-1 hidden w-56 rounded bg-ink px-2 py-1 text-left text-[11px] font-normal normal-case leading-snug text-white shadow-lg group-hover/warn:block",
          compact ? "left-0" : "right-0",
        )}
      >
        {shift.warnings!.map((item) => (
          <span key={item.code} className="block">
            {item.message}
          </span>
        ))}
      </span>
    </span>
  ) : null;
  return (
    <button
      type="button"
      draggable={canEdit && !external}
      className={cn(
        "relative block h-full w-full rounded px-2 text-left text-xs",
        external ? "cursor-default border border-neutral-300 bg-[#ededed] text-neutral-800" : "text-white",
        compact ? "py-0.5" : "py-1",
        !external &&
          (shift.published
            ? "border border-transparent"
            : "border border-dashed border-white/80 opacity-80"),
        !canEdit && !external && "cursor-default",
      )}
      style={external ? undefined : { backgroundColor: `#${shift.jobColor ?? color}` }}
      onClick={(event) => {
        event.stopPropagation();
        if (external) return;
        onOpen?.(shift);
      }}
      onDragOver={(event) => {
        if (!canEdit) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = event.altKey ? "copy" : "move";
      }}
      onDragStart={(event) => {
        if (!canEdit) {
          event.preventDefault();
          return;
        }
        const rect = event.currentTarget.getBoundingClientRect();
        const offsetPx = event.clientX - rect.left;
        beginShiftDrag(offsetPx);
        event.dataTransfer.setData(SHIFT_DRAG_TYPE, shift.id);
        event.dataTransfer.setData("application/x-esp-shift-offset", String(offsetPx));
        event.dataTransfer.setData("text/plain", shift.id);
        event.dataTransfer.effectAllowed = "copyMove";
      }}
      onDragEnd={() => {
        window.setTimeout(endShiftDrag, 0);
      }}
    >
      {external ? null : (
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded">
        <BreakOverlay shift={shift} strip={!compact} />
      </div>
      )}
      {compact ? null : warningIcon}
      <div
        className={cn(
          "relative",
          compact && "flex h-full items-center justify-between gap-2",
          !compact && warned && "pr-4",
        )}
        title={compact ? undefined : fullLabel}
      >
        {external ? (
          <>
            <div className={cn("font-semibold", compact && "min-w-0 truncate")}>
              {fullLabel}
            </div>
            <div className={cn("truncate", compact && "text-right")}>
              {shift.externalCompanyName}
            </div>
          </>
        ) : (
        <>
        <div className={cn("font-semibold", compact && "flex min-w-0 shrink-0 items-center gap-1")}>
          {compact ? warningIcon : null}
          {shift.generated ? (
            <span className="shrink-0" title="Made by Generate week" aria-label="Generated">
              ✦
            </span>
          ) : null}
          {timeLabel}
          {shift.published ? null : compact ? (
            <span className="ml-1 uppercase">Draft</span>
          ) : null}
        </div>
        {compact ? (
          <div className="min-w-0 truncate text-right">
            {shift.jobName || "No job"}
          </div>
        ) : (
          <div>
            {viewBy === "employee" ? (
              shift.jobName || "No job"
            ) : (
              <span className="inline-flex items-center gap-1">
                {shift.loaned ? <LoanedMark homeCompanyName={shift.homeCompanyName} /> : null}
                {shift.userName || "Unassigned"}
              </span>
            )}
          </div>
        )}
        {shift.published || compact ? null : (
          <div className="font-semibold uppercase">Draft</div>
        )}
        </>
        )}
      </div>
    </button>
  );
}
