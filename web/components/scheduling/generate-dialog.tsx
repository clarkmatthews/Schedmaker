"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Textarea } from "@/components/ui/input";
import {
  generateWeekAction,
  generatorInfoAction,
  interpretRequestAction,
  removeScheduleRequestAction,
  saveScheduleRequestsAction,
} from "@/lib/actions/generator";
import type { RunSummary } from "@/lib/generator/output";
import type { RequestDraft } from "@/lib/ai/intake";
import { formatDateKey } from "@/lib/scheduling/availability";
import { formatCurrencyUsd } from "@/lib/scheduling/totals";

type Info = {
  weekStartKey: string;
  aiEnabled: boolean;
  hasStaffing: boolean;
  requests: { id: string; summary: string }[];
};

function hours(value: number) {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function SummaryView({ summary }: { summary: RunSummary }) {
  return (
    <div className="space-y-2 text-sm text-ink">
      <p className="font-medium">
        {summary.assignedCount} draft shift{summary.assignedCount === 1 ? "" : "s"} ({hours(summary.assignedHours)} hours)
        {summary.unassignedCount
          ? `, plus ${summary.unassignedCount} Unassigned (${hours(summary.unfilledHours)} hours nobody could cover)`
          : ", and every staffing need is covered"}
        .
      </p>
      <ul className="list-disc space-y-1 pl-5 text-muted">
        {summary.estimatedLabor != null ? <li>Estimated pay for the new shifts: {formatCurrencyUsd(summary.estimatedLabor)} (before overtime).</li> : null}
        {summary.replacedCount ? <li>Replaced {summary.replacedCount} earlier generated draft{summary.replacedCount === 1 ? "" : "s"}.</li> : null}
        {summary.keptCount ? <li>Kept {summary.keptCount} shift{summary.keptCount === 1 ? "" : "s"} already on this week.</li> : null}
        {summary.skippedDays.length ? (
          <li>
            Skipped {summary.skippedDays.map((day) => `${formatDateKey(day.dayKey)} (${day.reason})`).join(", ")}.
          </li>
        ) : null}
        {summary.noStaffing ? <li>No staffing needs are set for this team, so nothing needed filling. Set them in Company settings → Staffing and shifts.</li> : null}
        {summary.noPeople ? <li>Nobody on this team has a job assigned, so there was nobody to schedule.</li> : null}
        {summary.solveMs != null ? <li>Solved in {(summary.solveMs / 1000).toFixed(1)} s.</li> : null}
      </ul>
      {summary.failures.length ? (
        <div className="rounded border border-red-200 bg-red-50 p-2 text-red-700">
          <p className="font-medium">These failed a rule check and were saved as Unassigned:</p>
          <ul className="list-disc pl-5">
            {summary.failures.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {summary.softNotes?.length ? (
        <div className="rounded border border-border bg-neutral-50 p-2 text-ink">
          <p className="font-medium">Went past soft goals:</p>
          <ul className="list-disc pl-5">
            {summary.softNotes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {summary.warnings.length ? (
        <div className="rounded border border-amber-200 bg-amber-50 p-2 text-amber-800">
          <p className="font-medium">Warning marks to review:</p>
          <ul className="list-disc pl-5">
            {summary.warnings.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-muted">The new shifts are drafts. Review and edit them, then publish.</p>
    </div>
  );
}

export function GenerateDialog({
  companyId,
  teamId,
  weekStartKey,
  onClose,
  onChanged,
}: {
  companyId: string;
  teamId: string;
  weekStartKey: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [drafts, setDrafts] = useState<RequestDraft[] | null>(null);
  const [questions, setQuestions] = useState<string[]>([]);
  const [busy, setBusy] = useState<"reading" | "saving" | "generating" | null>(null);
  const [summary, setSummary] = useState<RunSummary | null>(null);

  async function load() {
    const result = await generatorInfoAction(companyId, teamId, weekStartKey);
    if ("error" in result) setError(result.error ?? "Could not load the generator.");
    else setInfo(result);
  }

  useEffect(() => {
    let cancelled = false;
    generatorInfoAction(companyId, teamId, weekStartKey).then((result) => {
      if (cancelled) return;
      if ("error" in result) setError(result.error ?? "Could not load the generator.");
      else setInfo(result);
    });
    return () => {
      cancelled = true;
    };
  }, [companyId, teamId, weekStartKey]);

  async function interpret() {
    setBusy("reading");
    setError(null);
    setQuestions([]);
    const result = await interpretRequestAction(companyId, teamId, weekStartKey, text);
    setBusy(null);
    if ("error" in result) {
      setError(result.error ?? "Could not read the request.");
      return;
    }
    setDrafts(result.drafts);
    setQuestions(result.questions);
  }

  async function confirm() {
    if (!drafts?.length) return;
    setBusy("saving");
    setError(null);
    const result = await saveScheduleRequestsAction(companyId, teamId, drafts, text);
    setBusy(null);
    if ("error" in result) {
      setError(result.error ?? "Could not save.");
      return;
    }
    setDrafts(null);
    setQuestions([]);
    setText("");
    await load();
  }

  async function remove(id: string) {
    const result = await removeScheduleRequestAction(companyId, id);
    if ("error" in result) setError(result.error ?? "Could not remove.");
    else await load();
  }

  async function generate() {
    setBusy("generating");
    setError(null);
    const result = await generateWeekAction(companyId, teamId, weekStartKey);
    setBusy(null);
    if ("error" in result) {
      setError(result.error ?? "Could not generate.");
      return;
    }
    setSummary(result.summary);
    onChanged();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-5">
        <h2 className="text-lg font-semibold text-ink">
          Generate week{info ? ` of ${formatDateKey(info.weekStartKey)}` : ""}
        </h2>

        {summary ? (
          <div className="mt-3">
            <SummaryView summary={summary} />
            <div className="mt-4 flex justify-end">
              <Button type="button" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        ) : !info ? (
          <p className="mt-3 text-sm text-muted">{error ?? "Loading…"}</p>
        ) : (
          <div className="mt-3 space-y-4 text-sm">
            <p className="text-muted">
              Builds draft shifts from staffing needs, shift shapes, hour limits, availability and labor rules. Published
              shifts, shifts you made or changed, and locked or past days stay as they are. Earlier generated drafts you
              have not touched are replaced.
            </p>
            {!info.hasStaffing ? (
              <p className="rounded border border-amber-200 bg-amber-50 p-2 text-amber-800">
                This team has no staffing needs yet. Set how many people each job needs in Company settings → Staffing
                and shifts first.
              </p>
            ) : null}

            <div>
              <p className="font-medium text-ink">Requests for this week</p>
              {info.requests.length ? (
                <ul className="mt-1 space-y-1">
                  {info.requests.map((request) => (
                    <li key={request.id} className="flex items-start justify-between gap-2">
                      <span>{request.summary}</span>
                      <button type="button" className="shrink-0 text-xs text-red-600 hover:underline" onClick={() => remove(request.id)}>
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-muted">None.</p>
              )}
            </div>

            {info.aiEnabled ? (
              <div className="space-y-2">
                <label className="block font-medium text-ink" htmlFor="generator-request">
                  Describe a request
                </label>
                <Textarea
                  id="generator-request"
                  rows={2}
                  value={text}
                  maxLength={1000}
                  placeholder="Maria can't close on Tuesdays this month. Add one more server Friday 6–9pm."
                  onChange={(event) => {
                    setText(event.target.value);
                    setDrafts(null);
                  }}
                />
                {drafts ? (
                  <div className="rounded border border-border p-2">
                    {drafts.length ? (
                      <>
                        <p className="font-medium text-ink">Is this right?</p>
                        <ul className="mt-1 list-disc pl-5">
                          {drafts.map((draft, index) => (
                            <li key={index}>{draft.summary}</li>
                          ))}
                        </ul>
                      </>
                    ) : (
                      <p className="text-muted">No request could be read from that.</p>
                    )}
                    {questions.length ? (
                      <ul className="mt-1 list-disc pl-5 text-amber-800">
                        {questions.map((question) => (
                          <li key={question}>{question}</li>
                        ))}
                      </ul>
                    ) : null}
                    <div className="mt-2 flex justify-end gap-2">
                      <Button type="button" variant="ghost" onClick={() => setDrafts(null)}>
                        Discard
                      </Button>
                      {drafts.length ? (
                        <Button type="button" disabled={busy != null} onClick={confirm}>
                          {busy === "saving" ? "Saving…" : "Confirm"}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-muted">
                      Read by Claude (Anthropic). Names, jobs and times are sent; pay, phone numbers and email are not.
                    </p>
                    <Button type="button" variant="outline" disabled={busy != null || !text.trim()} onClick={interpret}>
                      {busy === "reading" ? "Reading…" : "Read request"}
                    </Button>
                  </div>
                )}
              </div>
            ) : null}

            <FieldError message={error} />
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" disabled={busy === "generating"} onClick={onClose}>
                Cancel
              </Button>
              <Button type="button" disabled={busy != null} onClick={generate}>
                {busy === "generating" ? "Generating… (up to a minute)" : "Generate drafts"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
