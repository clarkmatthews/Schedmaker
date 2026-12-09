"use client";

import { formatInTimeZone } from "date-fns-tz";
import { ShiftCard } from "@/components/scheduling/shift-card";
import type { AvailabilityBar } from "@/lib/scheduling/availability";
import {
  SHIFT_DRAG_TYPE,
  type CalendarRow,
  type CalendarShift,
  type ViewBy,
} from "@/components/scheduling/types";
import { formatHoursOt, uniqueEmployeeCount } from "@/lib/scheduling/totals";
import { LoanedMark } from "@/components/scheduling/loaned-mark";
import { HelpTip } from "@/components/ui/help-tip";
import { dayCoverage, dayKeyOf, hourlyCoverage, type StaffingRow } from "@/lib/scheduling/coverage";

export function WeekView({
  days,
  rows,
  viewBy,
  shiftsFor,
  barsFor,
  timezone,
  onCreate,
  onOpen,
  onPlace,
  onSelectDay,
  overtimeEnabled = false,
  copyLastTitle,
  onCopyLast,
  staffing = [],
}: {
  staffing?: StaffingRow[];
  days: Date[];
  rows: CalendarRow[];
  viewBy: ViewBy;
  timezone: string;
  shiftsFor: (rowId: string, day: Date) => CalendarShift[];
  barsFor?: (userId: string, day: Date) => AvailabilityBar[];
  onCreate?: (day: Date, rowId: string) => void;
  onOpen?: (shift: CalendarShift) => void;
  onPlace?: (shiftId: string, day: Date, rowId: string, copy: boolean) => void;
  onSelectDay: (day: Date) => void;
  overtimeEnabled?: boolean;
  copyLastTitle?: string;
  onCopyLast?: () => void;
}) {
  const dayTotals = days.map((day) => {
    const shifts = rows
      .flatMap((row) => shiftsFor(row.id, day))
      .filter((shift) => !shift.external);
    return {
      day,
      regularMs: shifts.reduce((sum, shift) => sum + (shift.regularMs ?? 0), 0),
      otMs: shifts.reduce((sum, shift) => sum + (shift.otMs ?? 0), 0),
      people: uniqueEmployeeCount(shifts),
    };
  });
  const grandRegular = dayTotals.reduce((sum, item) => sum + item.regularMs, 0);
  const grandOt = dayTotals.reduce((sum, item) => sum + item.otMs, 0);
  const allShifts = days.flatMap((day) => rows.flatMap((row) => shiftsFor(row.id, day)));
  const staffingCells = staffing.map((job) => {
    const cells = days.map((day) => {
      const dayKey = dayKeyOf(day, timezone);
      return { day, ...dayCoverage(job.byDay[dayKey], hourlyCoverage(allShifts, job.jobId, dayKey, timezone)) };
    });
    return {
      job,
      cells,
      needed: cells.reduce((sum, cell) => sum + cell.needed, 0),
      covered: cells.reduce((sum, cell) => sum + cell.covered, 0),
    };
  });

  return (
    <div className="overflow-auto rounded-lg border border-border bg-white">
      <table className="min-w-full border-collapse text-sm">
        <thead>
          <tr className="bg-ink text-white">
            <th className="sticky left-0 z-20 bg-ink px-2 py-2 text-left">
              {onCopyLast ? (
                <button
                  type="button"
                  title={copyLastTitle}
                  aria-label={copyLastTitle}
                  className="rounded p-1 text-white hover:bg-white/10"
                  onClick={onCopyLast}
                >
                  <svg
                    className="h-4 w-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect width="13" height="13" x="9" y="9" rx="2" />
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                </button>
              ) : null}
              {onCopyLast ? <HelpTip topic="copyLastWeek" tone="onDark" /> : null}
            </th>
            {days.map((day) => (
              <th key={day.toISOString()} className="px-1 py-1 font-medium">
                <button
                  type="button"
                  className="w-full rounded px-2 py-1 hover:bg-white/10"
                  aria-label={`Open ${formatInTimeZone(day, timezone, "EEEE, MMM d")} in day view`}
                  onClick={() => onSelectDay(day)}
                >
                  {formatInTimeZone(day, timezone, "EEE d")}
                </button>
              </th>
            ))}
            <th className="sticky right-0 z-20 min-w-24 border-l border-white/20 bg-ink px-3 py-2 text-right font-medium">
              <span className="inline-flex items-center justify-end gap-1">
                {overtimeEnabled ? "Hours/OT" : "Hours"}
                <HelpTip topic="hoursOt" tone="onDark" align="end" />
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const rowShifts = days
              .flatMap((day) => shiftsFor(row.id, day))
              .filter((shift) => !shift.external);
            const rowRegular = rowShifts.reduce((sum, shift) => sum + (shift.regularMs ?? 0), 0);
            const rowOt = rowShifts.reduce((sum, shift) => sum + (shift.otMs ?? 0), 0);
            return (
              <tr key={`${viewBy}-${row.id}`} className="border-t border-border align-top">
                <td className="sticky left-0 z-10 min-w-36 bg-white px-3 py-2 font-medium">
                  <span className="inline-flex items-center gap-1">
                    {row.loaned ? <LoanedMark homeCompanyName={row.homeCompanyName} /> : null}
                    {row.label}
                    {viewBy === "employee" && row.id === "" ? (
                      <HelpTip topic="unassigned" />
                    ) : null}
                  </span>
                </td>
                {days.map((day) => {
                  const cellShifts = shiftsFor(row.id, day);
                  return (
                    <td
                      key={day.toISOString()}
                      className="group min-w-28 border-l border-border p-1 hover:bg-teal/5"
                      onClick={() => onCreate?.(day, row.id)}
                      onDragOver={(event) => {
                        if (!onPlace) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = event.altKey ? "copy" : "move";
                      }}
                      onDrop={(event) => {
                        if (!onPlace) return;
                        event.preventDefault();
                        const shiftId =
                          event.dataTransfer.getData(SHIFT_DRAG_TYPE) ||
                          event.dataTransfer.getData("text/plain");
                        if (shiftId) {
                          onPlace(shiftId, day, row.id, event.altKey);
                        }
                      }}
                    >
                      <div className="space-y-1">
                        {viewBy === "employee" && row.id
                          ? (barsFor?.(row.id, day) ?? []).map((bar) => (
                              <div
                                key={bar.key}
                                title={bar.allDay ? "Unavailable all day" : bar.label}
                                className={`truncate rounded-sm bg-red-600 text-[10px] font-medium leading-4 text-white ${bar.allDay ? "h-1" : "px-1"}`}
                                onClick={(event) => event.stopPropagation()}
                              >
                                {bar.allDay ? null : bar.shortLabel}
                              </div>
                            ))
                          : null}
                        {cellShifts.map((shift) => (
                          <ShiftCard
                            key={shift.id}
                            shift={shift}
                            viewBy={viewBy}
                            color={row.color}
                            timezone={timezone}
                            canEdit={Boolean(onPlace) && !shift.external}
                            onOpen={shift.external ? undefined : onOpen}
                          />
                        ))}
                        {onCreate ? (
                          <div className="pointer-events-none hidden h-6 items-center justify-center text-lg text-teal group-hover:flex">
                            +
                          </div>
                        ) : null}
                      </div>
                    </td>
                  );
                })}
                <td className="sticky right-0 z-10 border-l border-border bg-neutral-50 px-3 py-2 text-right tabular-nums">
                  {formatHoursOt(rowRegular, rowOt, overtimeEnabled)}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="sticky bottom-0 z-20 border-t border-border bg-neutral-100">
            <td className="sticky left-0 z-30 bg-neutral-100 px-3 py-2 font-medium">Totals</td>
            {dayTotals.map((item) => (
              <td
                key={item.day.toISOString()}
                className="border-l border-border px-3 py-2 text-center text-xs leading-tight"
              >
                <div className="tabular-nums font-medium">
                  {formatHoursOt(item.regularMs, item.otMs, overtimeEnabled)}
                </div>
                <div className="text-muted">{item.people}</div>
              </td>
            ))}
            <td className="sticky right-0 z-30 border-l border-border bg-neutral-100 px-3 py-2 text-right tabular-nums font-medium">
              {formatHoursOt(grandRegular, grandOt, overtimeEnabled)}
            </td>
          </tr>
          {staffingCells.map(({ job, cells, needed, covered }, index) => (
            <tr key={job.jobId} className={`border-t border-border bg-neutral-50${index === 0 ? " border-t-2 border-t-neutral-300" : ""}`}>
              <td className="sticky left-0 z-10 bg-neutral-50 px-3 py-1.5 text-xs font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: `#${job.color}` }} />
                  {job.name} needed
                  {index === 0 ? <HelpTip topic="staffingRows" /> : null}
                </span>
              </td>
              {cells.map((cell) => (
                <td
                  key={cell.day.toISOString()}
                  className={`border-l border-border px-3 py-1.5 text-center text-xs tabular-nums ${cell.needed === 0 ? "text-muted" : cell.short > 0 ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}
                  title={cell.needed ? `${cell.covered} of ${cell.needed} needed person-hours scheduled` : "No staffing need"}
                >
                  {cell.needed === 0 ? "–" : cell.short > 0 ? `${cell.short}h short` : "Covered"}
                </td>
              ))}
              <td className="sticky right-0 z-10 border-l border-border bg-neutral-50 px-3 py-1.5 text-right text-xs tabular-nums">
                {covered}/{needed}h
              </td>
            </tr>
          ))}
        </tfoot>
      </table>
    </div>
  );
}
