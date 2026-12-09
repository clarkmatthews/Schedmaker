"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import {
  approveTimeOffAction,
  cancelTimeOffAction,
  denyTimeOffAction,
  requestTimeOffAction,
} from "@/lib/actions/time-off";
import { endSlotOptions, slotOptions } from "@/lib/scheduling/time-grid";
import type { TimeOffView } from "@/lib/services/time-off";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label, Select } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const STARTS = slotOptions().filter((option) => option.index < 96);
const ENDS = endSlotOptions().filter((option) => option.index > 0);

function day(key: string) {
  return format(parseISO(`${key}T12:00:00`), "EEE, MMM d");
}

function clock(minutes: number) {
  const hour24 = Math.floor(minutes / 60) % 24;
  const hour = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour}:${String(minutes % 60).padStart(2, "0")} ${hour24 < 12 ? "AM" : "PM"}`;
}

function when(item: TimeOffView) {
  const dates = item.from === item.to ? day(item.from) : `${day(item.from)} – ${day(item.to)}`;
  if (item.allDay || item.startMinutes == null || item.endMinutes == null) return dates;
  return `${dates}, ${clock(item.startMinutes)}–${clock(item.endMinutes)}`;
}

const STATUS_STYLE: Record<TimeOffView["status"], string> = {
  pending: "bg-amber-100 text-amber-800",
  approved: "bg-emerald-100 text-emerald-800",
  denied: "bg-red-100 text-red-800",
  cancelled: "bg-black/5 text-muted",
};

const STATUS_LABEL: Record<TimeOffView["status"], string> = {
  pending: "Waiting",
  approved: "Approved",
  denied: "Denied",
  cancelled: "Cancelled",
};

function StatusPill({ status }: { status: TimeOffView["status"] }) {
  return (
    <span className={cn("rounded px-2 py-0.5 text-xs font-semibold", STATUS_STYLE[status])}>
      {STATUS_LABEL[status]}
    </span>
  );
}

function Conflicts({ item }: { item: TimeOffView }) {
  if (item.conflicts.length === 0) return null;
  return (
    <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      <div className="font-semibold">
        Already scheduled on {item.conflicts.length === 1 ? "this shift" : `${item.conflicts.length} shifts`}:
      </div>
      <ul className="mt-1 space-y-0.5">
        {item.conflicts.map((shift) => (
          <li key={shift.shiftId}>
            {day(shift.date)} · {shift.start}–{shift.end}
            {shift.job ? ` · ${shift.job}` : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TimeOffPanel({
  companyId,
  today,
  canApprove,
  mine,
  pending,
  upcoming,
}: {
  companyId: string;
  /** YYYY-MM-DD in the company's time zone. */
  today: string;
  canApprove: boolean;
  mine: TimeOffView[];
  pending: TimeOffView[];
  upcoming: TimeOffView[];
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [allDay, setAllDay] = useState(true);
  const [from, setFrom] = useState("");
  const [formVersion, setFormVersion] = useState(0);
  const [denying, setDenying] = useState<string | null>(null);
  const [denyNote, setDenyNote] = useState("");

  function act(fn: () => Promise<{ error?: string; status?: string }>, done?: (status?: string) => void) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await fn();
      if (result.error) {
        setError(result.error);
        return;
      }
      done?.(result.status);
      router.refresh();
    });
  }

  return (
    <section id="time-off" className="max-w-5xl scroll-mt-20 space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-ink">Time off</h2>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Ask for days off here. A manager approves or denies the request, and approved time off
          shows on the schedule like any other unavailable time.
        </p>
      </div>

      {canApprove ? (
        <div className="rounded-lg border border-border bg-white">
          <div className="flex items-center gap-2 border-b border-border px-5 py-3">
            <h3 className="font-semibold text-ink">Waiting for approval</h3>
            {pending.length ? (
              <span className="rounded-full bg-amber-100 px-2 text-xs font-semibold text-amber-800">
                {pending.length}
              </span>
            ) : null}
          </div>
          {pending.length === 0 ? (
            <p className="px-5 py-4 text-sm text-muted">No requests waiting.</p>
          ) : (
            <ul className="divide-y divide-border">
              {pending.map((item) => (
                <li key={item.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-ink">{item.person}</div>
                      <div className="text-sm text-ink">{when(item)}</div>
                      {item.note ? <div className="mt-1 text-sm text-muted">&ldquo;{item.note}&rdquo;</div> : null}
                      <div className="mt-1 text-xs text-muted">
                        Asked {format(parseISO(item.createdAt), "MMM d, h:mm a")}
                      </div>
                    </div>
                    {denying === item.id ? null : (
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          disabled={busy}
                          onClick={() => act(() => approveTimeOffAction(item.id), () => setNotice("Approved."))}
                        >
                          Approve
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy}
                          onClick={() => {
                            setDenying(item.id);
                            setDenyNote("");
                          }}
                        >
                          Deny
                        </Button>
                      </div>
                    )}
                  </div>
                  <Conflicts item={item} />
                  {denying === item.id ? (
                    <div className="mt-3 flex flex-wrap items-end gap-2">
                      <div className="min-w-64 flex-1">
                        <Label htmlFor={`deny-${item.id}`}>Reason (optional, sent to {item.person})</Label>
                        <Input
                          id={`deny-${item.id}`}
                          value={denyNote}
                          maxLength={500}
                          onChange={(event) => setDenyNote(event.target.value)}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="danger"
                        disabled={busy}
                        onClick={() =>
                          act(() => denyTimeOffAction(item.id, denyNote), () => {
                            setDenying(null);
                            setNotice("Denied.");
                          })
                        }
                      >
                        Deny request
                      </Button>
                      <Button type="button" variant="ghost" onClick={() => setDenying(null)}>
                        Back
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <form
          key={formVersion}
          className="space-y-4 rounded-lg border border-border bg-white p-5"
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            act(
              () => requestTimeOffAction(companyId, formData),
              (status) => {
                setNotice(status === "approved" ? "Time off saved." : "Request sent. You'll hear back when a manager decides.");
                setFormVersion((value) => value + 1);
                setFrom("");
                setAllDay(true);
              },
            );
          }}
        >
          <h3 className="font-semibold text-ink">Request time off</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="timeOffFrom">First day</Label>
              <Input
                id="timeOffFrom"
                name="from"
                type="date"
                min={today}
                required
                value={from}
                onChange={(event) => setFrom(event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="timeOffTo">Last day</Label>
              <Input id="timeOffTo" name="to" type="date" min={from || today} required />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={allDay} onChange={(event) => setAllDay(event.target.checked)} />
            All day
          </label>
          <input type="hidden" name="allDay" value={allDay ? "true" : "false"} />
          {allDay ? null : (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="timeOffStart">From</Label>
                <Select id="timeOffStart" name="startMinutes" defaultValue="540">
                  {STARTS.map((option) => (
                    <option key={option.index} value={option.index * 15}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="timeOffEnd">Until</Label>
                <Select id="timeOffEnd" name="endMinutes" defaultValue="1020">
                  {ENDS.map((option) => (
                    <option key={option.index} value={option.index * 15}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          )}
          <div>
            <Label htmlFor="timeOffNote">Note for your manager (optional)</Label>
            <Input id="timeOffNote" name="note" maxLength={500} placeholder="Family wedding" />
          </div>
          <Button type="submit" disabled={busy}>
            {canApprove ? "Save time off" : "Send request"}
          </Button>
          <FieldError message={error} />
          {notice ? <p className="text-sm text-teal-dark">{notice}</p> : null}
        </form>

        <div className="rounded-lg border border-border bg-white">
          <h3 className="border-b border-border px-5 py-3 font-semibold text-ink">Your requests</h3>
          {mine.length === 0 ? (
            <p className="px-5 py-4 text-sm text-muted">You haven&rsquo;t asked for time off recently.</p>
          ) : (
            <ul className="divide-y divide-border">
              {mine.map((item) => (
                <li key={item.id} className="px-5 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-ink">{when(item)}</span>
                        <StatusPill status={item.status} />
                      </div>
                      {item.note ? <div className="mt-0.5 text-xs text-muted">{item.note}</div> : null}
                      {item.status === "denied" && item.decisionNote ? (
                        <div className="mt-0.5 text-xs text-red-800">{item.decisionNote}</div>
                      ) : null}
                      {item.decidedBy && item.status !== "pending" ? (
                        <div className="mt-0.5 text-xs text-muted">
                          {STATUS_LABEL[item.status]} by {item.decidedBy}
                        </div>
                      ) : null}
                    </div>
                    {(item.status === "pending" || item.status === "approved") && item.to >= today ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() => act(() => cancelTimeOffAction(item.id), () => setNotice("Cancelled."))}
                      >
                        Cancel
                      </Button>
                    ) : null}
                  </div>
                  <Conflicts item={item} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {canApprove && upcoming.length ? (
        <div className="rounded-lg border border-border bg-white">
          <h3 className="border-b border-border px-5 py-3 font-semibold text-ink">Approved and coming up</h3>
          <ul className="divide-y divide-border">
            {upcoming.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0 text-sm">
                  <span className="font-medium text-ink">{item.person}</span>
                  <span className="text-muted"> · {when(item)}</span>
                  {item.conflicts.length ? (
                    <span className="ml-2 rounded bg-amber-100 px-1.5 text-xs font-semibold text-amber-800">
                      {item.conflicts.length} shift{item.conflicts.length === 1 ? "" : "s"} to cover
                    </span>
                  ) : null}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => act(() => cancelTimeOffAction(item.id), () => setNotice("Cancelled."))}
                >
                  Cancel
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
