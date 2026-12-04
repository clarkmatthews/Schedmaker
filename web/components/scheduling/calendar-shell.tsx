"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Copy, Printer, Sparkles, Trash2 } from "lucide-react";
import { parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { useRouter } from "next/navigation";
import {
  bulkPublishShiftsAction,
  clearShiftsAction,
  copyLastPeriodAction,
  copyShiftAction,
  createShiftsAction,
  deleteShiftAction,
  placeShiftAction,
  updateShiftAction,
} from "@/lib/actions/shifts";
import { dateParam, stepDate, type CalendarView } from "@/lib/scheduling/views";
import { SLOT_MINUTES } from "@/lib/scheduling/time-grid";
import {
  addDateKey,
  weekDayKeys,
  zonedDayKey,
  zonedDayStart,
  zonedShiftSlots,
} from "@/lib/scheduling/zoned";
import { Button } from "@/components/ui/button";
import { HelpTip } from "@/components/ui/help-tip";
import { TimezoneClock } from "@/components/scheduling/timezone-clock";
import {
  ShiftModal,
  breaksFromShift,
  type ShiftDraft,
} from "@/components/scheduling/shift-modal";
import { WeekView } from "@/components/scheduling/views/week-view";
import { DayView } from "@/components/scheduling/views/day-view";
import { LaborSummary } from "@/components/scheduling/labor-summary";
import { GenerateDialog } from "@/components/scheduling/generate-dialog";
import type { StaffingRow } from "@/lib/scheduling/coverage";
import { WhyThisShift } from "@/components/scheduling/why-this-shift";
import { availabilityBars, type UnavailableEntry } from "@/lib/scheduling/availability";
import { isLatePublish, type FairWorkweekRules } from "@/lib/scheduling/generator-rules";
import type {
  CalendarJob,
  CalendarResponsibility,
  CalendarShift,
  CalendarWorker,
  ViewBy,
} from "@/components/scheduling/types";
import {
  clampSlotsToWindow,
  hoursForDateKey,
  visibleRange,
  type HoursTemplateView,
} from "@/lib/scheduling/hours";

export function CalendarShell({
  companyId,
  teamId,
  view,
  dateIso,
  weekStartIso,
  rangeStartIso,
  rangeEndIso,
  timezone,
  shifts,
  unavailability = [],
  workers,
  jobs,
  responsibilities,
  hoursTemplate,
  overtimeEnabled = false,
  responsibilitiesEnabled = true,
  canEdit = false,
  fairWorkweek = null,
  staffing = [],
}: {
  companyId: string;
  teamId: string;
  view: CalendarView;
  dateIso: string;
  weekStartIso: string;
  rangeStartIso: string;
  rangeEndIso: string;
  timezone: string;
  shifts: CalendarShift[];
  unavailability?: UnavailableEntry[];
  workers: CalendarWorker[];
  jobs: CalendarJob[];
  responsibilities: CalendarResponsibility[];
  hoursTemplate: HoursTemplateView | null;
  overtimeEnabled?: boolean;
  responsibilitiesEnabled?: boolean;
  canEdit?: boolean;
  fairWorkweek?: FairWorkweekRules | null;
  /** Staffing need per job and hour, shown under the schedule. */
  staffing?: StaffingRow[];
}) {
  const router = useRouter();
  const date = parseISO(dateIso);
  const weekStart = parseISO(weekStartIso);
  // Days are company-zone midnights built from day keys, so the browser's own
  // time zone never decides which date a column shows.
  const weekStartKey = zonedDayKey(weekStart, timezone);
  const weekDays = weekDayKeys(weekStartKey).map((key) => zonedDayStart(key, timezone));
  const [viewBy, setViewBy] = useState<ViewBy>("employee");
  const [draft, setDraft] = useState<ShiftDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyConfirmOpen, setCopyConfirmOpen] = useState(false);
  const [copyPending, setCopyPending] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearPending, setClearPending] = useState(false);
  const rangeShifts = shifts.filter((shift) => {
    if (shift.external) return false;
    const start = parseISO(shift.start).getTime();
    return start >= parseISO(rangeStartIso).getTime() && start < parseISO(rangeEndIso).getTime();
  });
  const rangeDrafts = rangeShifts.filter((shift) => !shift.published).length;
  const rangePublished = rangeShifts.length - rangeDrafts;
  const periodName = view === "day" ? "day" : "week";

  async function clearRange(includePublished: boolean) {
    setClearPending(true);
    const result = await clearShiftsAction(companyId, teamId, rangeStartIso, rangeEndIso, includePublished);
    setClearPending(false);
    setClearOpen(false);
    if ("error" in result) {
      setError(result.error ?? "Could not clear shifts.");
      return;
    }
    setError(
      result.skipped
        ? `Cleared ${result.deleted} shift${result.deleted === 1 ? "" : "s"}. ${result.skipped} on locked days were kept.`
        : null,
    );
    router.refresh();
  }

  const allPublished = shifts.length > 0 && shifts.every((s) => s.published);

  const rows = useMemo(() => {
    if (viewBy === "employee") {
      const employeeRows = workers.map((w) => ({
        id: w.id,
        label: w.name,
        color: "48B7AB",
        loaned: w.loaned,
        homeCompanyName: w.homeCompanyName,
      }));
      if (!canEdit) return employeeRows;
      return [{ id: "", label: "Unassigned", color: "5B5B5B" }, ...employeeRows];
    }
    return [
      { id: "", label: "No job", color: "5B5B5B" },
      ...jobs.map((j) => ({ id: j.id, label: j.name, color: j.color })),
    ];
  }, [viewBy, workers, jobs, canEdit]);

  function barsFor(userId: string, day: Date) {
    if (!userId) return [];
    return availabilityBars(unavailability, userId, day, timezone);
  }

  function shiftsFor(rowId: string, day: Date) {
    return shifts.filter((shift) => {
      const start = parseISO(shift.start);
      const sameDay =
        formatInTimeZone(start, timezone, "yyyy-MM-dd") ===
        formatInTimeZone(day, timezone, "yyyy-MM-dd");
      if (shift.external && viewBy !== "employee") return false;
      const match =
        viewBy === "employee"
          ? (shift.userId ?? "") === rowId
          : (shift.jobId ?? "") === rowId;
      return sameDay && match;
    });
  }

  function goTo(nextView: CalendarView, nextDate: Date) {
    router.push(`?view=${nextView}&date=${dateParam(nextDate, timezone)}`);
  }

  function assignment(rowId: string) {
    if (viewBy === "job") return { userId: "", jobId: rowId };
    const worker = workers.find((item) => item.id === rowId);
    return {
      userId: rowId,
      jobId: worker?.primaryJobId ?? "",
    };
  }

  function openCreate(day: Date, rowId: string, startSlot = 36) {
    if (viewBy === "employee" && rowId) {
      const worker = workers.find((item) => item.id === rowId);
      if (worker?.assignable === false) return;
      if (!worker?.jobs?.length) return;
    }
    const dayKey = zonedDayKey(day, timezone);
    const hours = hoursForDateKey(hoursTemplate, dayKey);
    const range = hours && !hours.closed ? visibleRange(hours) : null;
    const clamped = clampSlotsToWindow(startSlot, Math.min(startSlot + 32, 95), range);
    setDraft({
      days: [dayKey],
      startSlot: clamped.startSlot,
      stopSlot: clamped.stopSlot,
      published: false,
      breaks: [],
      responsibilityIds: [],
      ...assignment(rowId),
    });
    setError(null);
  }

  function openEdit(shift: CalendarShift) {
    if (shift.external) return;
    const { dayKey, startSlot, stopSlot } = zonedShiftSlots(
      parseISO(shift.start),
      parseISO(shift.stop),
      timezone,
    );
    setDraft({
      shiftId: shift.id,
      days: [dayKey],
      startSlot,
      stopSlot,
      userId: shift.userId ?? "",
      jobId: shift.jobId ?? "",
      published: shift.published,
      breaks: breaksFromShift(shift.start, shift.breaks),
      responsibilityIds: shift.responsibilityIds,
      generated: shift.generated,
    });
    setError(null);
  }

  function draftForm(next: ShiftDraft) {
    const formData = new FormData();
    formData.set("days", JSON.stringify(next.days));
    formData.set("day", next.days[0] ?? dateParam(date, timezone));
    formData.set("startSlot", String(next.startSlot));
    formData.set("stopSlot", String(next.stopSlot));
    formData.set("userId", next.userId);
    formData.set("jobId", next.jobId);
    formData.set("published", next.published ? "true" : "false");
    formData.set("breaks", JSON.stringify(next.breaks));
    formData.set("responsibilityIds", JSON.stringify(next.responsibilityIds));
    return formData;
  }

  async function saveDraft() {
    if (!draft) return;
    const formData = draftForm(draft);
    const result = draft.shiftId
      ? await updateShiftAction(companyId, teamId, draft.shiftId, formData)
      : await createShiftsAction(companyId, teamId, formData);
    if (result.error) {
      setError(result.error);
      return;
    }
    setDraft(null);
    router.refresh();
  }

  async function copyDraft() {
    if (!draft?.shiftId) return;
    const formData = draftForm(draft);
    const result = await copyShiftAction(companyId, teamId, draft.shiftId, formData);
    if (result.error) {
      setError(result.error);
      return;
    }
    setDraft(null);
    router.refresh();
  }

  async function place(
    shiftId: string,
    day: Date,
    rowId: string,
    copy: boolean,
    startSlot?: number,
  ) {
    const shift = shifts.find((item) => item.id === shiftId);
    if (!shift) return;
    const start = parseISO(shift.start);
    const stop = parseISO(shift.stop);
    // Send the target day and slots in the company zone; the server builds the
    // instants. Keep the shift's length and, without a slot, its start time.
    const durationSlots = Math.round((stop.getTime() - start.getTime()) / (SLOT_MINUTES * 60_000));
    const nextStartSlot = startSlot ?? zonedShiftSlots(start, stop, timezone).startSlot;
    const formData = new FormData();
    formData.set("day", zonedDayKey(day, timezone));
    formData.set("startSlot", String(nextStartSlot));
    formData.set("stopSlot", String(nextStartSlot + durationSlots));
    const placedUserId = viewBy === "employee" ? rowId : shift.userId || "";
    const placedWorker = workers.find((item) => item.id === placedUserId);
    const placedJobId =
      viewBy === "job"
        ? rowId
        : placedWorker?.jobs?.some((job) => job.id === shift.jobId)
          ? shift.jobId || ""
          : (placedWorker?.primaryJobId ?? "");
    if (placedUserId && !placedJobId) return;
    formData.set("userId", placedUserId);
    formData.set("jobId", placedJobId);
    formData.set("copy", copy ? "true" : "false");
    const result = await placeShiftAction(companyId, teamId, shiftId, formData);
    if (result.error) {
      setError(result.error);
      return;
    }
    setError(null);
    router.refresh();
  }

  const label =
    view === "day"
      ? formatInTimeZone(date, timezone, "EEEE, MMM d, yyyy")
      : `${formatInTimeZone(weekStart, timezone, "MMM d")} – ${formatInTimeZone(
          zonedDayStart(addDateKey(weekStartKey, 6), timezone),
          timezone,
          "MMM d, yyyy",
        )}`;
  const copyLastTitle = view === "day" ? "Copy last week same day" : "Copy last week";
  const copyConfirmMessage =
    view === "day"
      ? "Are you sure you want to clear and replace this day?"
      : "Are you sure you want to clear and replace this week?";

  async function confirmCopyLast() {
    setCopyPending(true);
    try {
      const result = await copyLastPeriodAction(
        companyId,
        teamId,
        rangeStartIso,
        rangeEndIso,
      );
      if (result.error) {
        setError(result.error);
        return;
      }
      setError(null);
      router.refresh();
    } finally {
      setCopyPending(false);
      setCopyConfirmOpen(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-lg border border-border bg-white px-2 py-1.5">
        <div className="flex shrink-0 items-center">
          <IconButton label={view === "day" ? "Previous day" : "Previous week"} onClick={() => goTo(view, stepDate(view, date, -1, timezone))}>
            <ChevronLeft className="h-4 w-4" />
          </IconButton>
          <button
            type="button"
            className="rounded-md px-2 py-1 text-sm font-medium text-ink hover:bg-black/5"
            onClick={() => goTo(view, new Date())}
          >
            Today
          </button>
          <IconButton label={view === "day" ? "Next day" : "Next week"} onClick={() => goTo(view, stepDate(view, date, 1, timezone))}>
            <ChevronRight className="h-4 w-4" />
          </IconButton>
        </div>
        <div className="flex min-w-0 items-baseline gap-2">
          <h1 className="truncate text-base font-semibold text-ink">{label}</h1>
          <span className="hidden shrink-0 lg:inline">
            <TimezoneClock timezone={timezone} />
          </span>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <div className="flex rounded-md border border-border p-0.5" role="group" aria-label="Calendar view">
            {(["week", "day"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={view === option}
                className={`rounded px-2.5 py-1 text-sm font-medium ${view === option ? "bg-ink text-white" : "text-ink hover:bg-black/5"}`}
                onClick={() => goTo(option, date)}
              >
                {option === "week" ? "Week" : "Day"}
              </button>
            ))}
          </div>
          <div className="flex rounded-md border border-border p-0.5" role="group" aria-label="Rows">
            {(["employee", "job"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={viewBy === option}
                title={option === "employee" ? "A row per person" : "A row per job"}
                className={`rounded px-2.5 py-1 text-sm font-medium ${viewBy === option ? "bg-ink text-white" : "text-ink hover:bg-black/5"}`}
                onClick={() => setViewBy(option)}
              >
                {option === "employee" ? "People" : "Jobs"}
              </button>
            ))}
          </div>

          {canEdit ? (
            <Button
              className="whitespace-nowrap px-3 py-1.5"
              variant={allPublished ? "outline" : "primary"}
              onClick={async () => {
                if (
                  !allPublished &&
                  fairWorkweek &&
                  isLatePublish(parseISO(rangeStartIso), fairWorkweek) &&
                  !window.confirm(
                    `Fair workweek rules for this location ask for ${fairWorkweek.advanceNoticeDays} days’ notice, and this ${periodName} starts sooner. Late schedules and later changes can owe predictability pay. Publish anyway?`,
                  )
                ) {
                  return;
                }
                await bulkPublishShiftsAction(companyId, teamId, !allPublished, rangeStartIso, rangeEndIso);
                router.refresh();
              }}
            >
              {allPublished ? `Unpublish ${periodName}` : `Publish ${periodName}`}
            </Button>
          ) : null}

          <ToolbarMenu
            items={[
              ...(canEdit
                ? [
                    {
                      label: "Generate week",
                      hint: "Fill this week with draft shifts from staffing needs",
                      icon: <Sparkles className="h-4 w-4" />,
                      onSelect: () => setGenerateOpen(true),
                    },
                    {
                      label: copyLastTitle,
                      hint: "Replace these dates with last week’s shifts",
                      icon: <Copy className="h-4 w-4" />,
                      onSelect: () => setCopyConfirmOpen(true),
                    },
                    {
                      label: view === "day" ? "Clear day" : "Clear week",
                      hint: rangeShifts.length ? "Delete drafts, or all shifts, on these dates" : "Nothing to clear",
                      icon: <Trash2 className="h-4 w-4" />,
                      danger: true,
                      disabled: rangeShifts.length === 0,
                      onSelect: () => setClearOpen(true),
                    },
                  ]
                : []),
              {
                label: "Print week",
                hint: "Printer-friendly page in a new tab",
                icon: <Printer className="h-4 w-4" />,
                onSelect: () =>
                  window.open(
                    `/app/companies/${companyId}/teams/${teamId}/scheduling/print?date=${dateParam(date, timezone)}`,
                    "_blank",
                  ),
              },
            ]}
          />
          <HelpTip topic="scheduleToolbar" align="end" />
        </div>
      </div>

      {error && !draft ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : null}

      {view === "day" ? (
        <DayView
          day={date}
          rows={rows}
          viewBy={viewBy}
          timezone={timezone}
          shiftsFor={shiftsFor}
          barsFor={barsFor}
          onCreate={canEdit ? openCreate : undefined}
          onOpen={canEdit ? openEdit : undefined}
          onPlace={canEdit ? place : undefined}
          hoursTemplate={hoursTemplate}
          overtimeEnabled={overtimeEnabled}
          staffing={canEdit ? staffing : []}
          copyLastTitle={canEdit ? copyLastTitle : undefined}
          onCopyLast={canEdit ? () => setCopyConfirmOpen(true) : undefined}
        />
      ) : (
        <WeekView
          days={weekDays}
          rows={rows}
          viewBy={viewBy}
          timezone={timezone}
          shiftsFor={shiftsFor}
          barsFor={barsFor}
          onCreate={canEdit ? openCreate : undefined}
          onOpen={canEdit ? openEdit : undefined}
          onPlace={canEdit ? place : undefined}
          onSelectDay={(day) => goTo("day", day)}
          overtimeEnabled={overtimeEnabled}
          staffing={canEdit ? staffing : []}
          copyLastTitle={canEdit ? copyLastTitle : undefined}
          onCopyLast={canEdit ? () => setCopyConfirmOpen(true) : undefined}
        />
      )}

      {canEdit ? (
        <LaborSummary
          shifts={shifts}
          overtimeEnabled={overtimeEnabled}
          timezone={timezone}
        />
      ) : null}

      {copyConfirmOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-5">
            <p className="text-sm font-medium text-ink">{copyConfirmMessage}</p>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={copyPending}
                onClick={() => setCopyConfirmOpen(false)}
              >
                No
              </Button>
              <Button type="button" disabled={copyPending} onClick={confirmCopyLast}>
                {copyPending ? "Copying…" : "Yes"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {clearOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md space-y-3 rounded-lg bg-white p-5 text-sm">
            <p className="font-medium text-ink">
              Clear this {periodName}? It has {rangeDrafts} draft shift{rangeDrafts === 1 ? "" : "s"}
              {rangePublished ? ` and ${rangePublished} published shift${rangePublished === 1 ? "" : "s"}` : ""}.
            </p>
            <p className="text-muted">
              Deleted shifts cannot be brought back. Shifts on locked days are kept.
              {rangePublished
                ? " Clearing published shifts emails the people who lose a future shift."
                : ""}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" disabled={clearPending} onClick={() => setClearOpen(false)}>
                Cancel
              </Button>
              {rangeDrafts ? (
                <Button
                  type="button"
                  variant={rangePublished ? "outline" : "danger"}
                  disabled={clearPending}
                  onClick={() => clearRange(false)}
                >
                  {clearPending ? "Clearing…" : `Clear ${rangeDrafts} draft${rangeDrafts === 1 ? "" : "s"}`}
                </Button>
              ) : null}
              {rangePublished ? (
                <Button type="button" variant="danger" disabled={clearPending} onClick={() => clearRange(true)}>
                  {clearPending ? "Clearing…" : `Clear all ${rangeShifts.length}`}
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {generateOpen ? (
        <GenerateDialog
          companyId={companyId}
          teamId={teamId}
          weekStartKey={formatInTimeZone(weekStart, timezone, "yyyy-MM-dd")}
          onClose={() => setGenerateOpen(false)}
          onChanged={() => router.refresh()}
        />
      ) : null}

      {draft ? (
        <ShiftModal
          draft={draft}
          weekDays={weekDays}
          timezone={timezone}
          workers={workers.filter(
            (worker) => worker.assignable !== false || worker.id === draft.userId,
          )}
          jobs={jobs}
          responsibilities={responsibilities}
          responsibilitiesEnabled={responsibilitiesEnabled}
          hoursTemplate={hoursTemplate}
          error={error}
          onChange={setDraft}
          onClose={() => setDraft(null)}
          onSave={saveDraft}
          onCopy={copyDraft}
          onDelete={
            draft.shiftId
              ? async () => {
                  await deleteShiftAction(companyId, teamId, draft.shiftId!);
                  setDraft(null);
                  router.refresh();
                }
              : undefined
          }
        >
          {draft.shiftId && draft.generated ? (
            <WhyThisShift companyId={companyId} teamId={teamId} shiftId={draft.shiftId} />
          ) : null}
        </ShiftModal>
      ) : null}
    </div>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className="rounded-md p-1.5 text-ink hover:bg-black/5"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

type ToolbarItem = {
  label: string;
  hint?: string;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

/** The "More" menu: less frequent schedule actions in one place. */
function ToolbarMenu({ items }: { items: ToolbarItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-sm font-medium text-ink hover:bg-black/5"
        onClick={() => setOpen((value) => !value)}
      >
        More
        <ChevronDown className="h-4 w-4" />
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 z-40 mt-1 w-72 rounded-lg border border-border bg-white p-1 shadow-lg">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              className={`flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-50 ${item.danger ? "text-red-700" : "text-ink"}`}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              <span className="mt-0.5 shrink-0">{item.icon}</span>
              <span>
                <span className="block font-medium">{item.label}</span>
                {item.hint ? <span className="block text-xs text-muted">{item.hint}</span> : null}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
