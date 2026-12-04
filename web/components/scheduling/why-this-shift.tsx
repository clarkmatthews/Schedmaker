"use client";

import { useState } from "react";
import { explainShiftAction } from "@/lib/actions/generator";

/** "Why this shift?" for a draft the generator made. */
export function WhyThisShift({
  companyId,
  teamId,
  shiftId,
}: {
  companyId: string;
  teamId: string;
  shiftId: string;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [lines, setLines] = useState<string[] | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(useAi: boolean) {
    setLoading(true);
    setError(null);
    const result = await explainShiftAction(companyId, teamId, shiftId, useAi);
    setLoading(false);
    if ("error" in result) {
      setError(result.error ?? "Could not load the explanation.");
      return;
    }
    setLines(result.lines);
    setText(result.text);
    setAiEnabled(result.aiEnabled);
    if ("aiError" in result && result.aiError) setError(result.aiError);
  }

  return (
    <div className="rounded border border-border bg-black/[0.02] p-2 text-sm">
      <button
        type="button"
        className="font-medium text-teal-dark hover:underline"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next && !lines) void load(true);
        }}
      >
        {open ? "Hide why" : "Why this shift?"}
      </button>
      {open ? (
        <div className="mt-2 space-y-2">
          {loading ? <p className="text-muted">Loading…</p> : null}
          {text ? <p className="text-ink">{text}</p> : null}
          {lines ? (
            <details open={!text}>
              <summary className="cursor-pointer text-xs text-muted">The facts the generator used</summary>
              <ul className="mt-1 space-y-0.5 text-xs text-muted">
                {lines.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            </details>
          ) : null}
          {lines && aiEnabled && !text && !loading ? (
            <button type="button" className="text-xs text-teal-dark hover:underline" onClick={() => load(true)}>
              Explain in plain words
            </button>
          ) : null}
          {error ? <p className="text-xs text-red-600">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
