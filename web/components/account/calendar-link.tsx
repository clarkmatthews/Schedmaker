"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { HelpTip } from "@/components/ui/help-tip";
import { FieldError, Input } from "@/components/ui/input";
import { createCalendarLinkAction } from "@/lib/actions/calendar";

export function CalendarLink({ createdAt }: { createdAt: string | null }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <section className="space-y-2 rounded-lg border border-border bg-white p-5">
      <h2 className="flex items-center gap-1 text-lg font-semibold">
        Calendar feed
        <HelpTip topic="icalFeed" />
      </h2>
      <p className="text-sm text-muted">
        Subscribe to your published shifts in Google Calendar, Apple Calendar or Outlook. Keep the link private:
        anyone who has it can see your shifts.
      </p>
      {url ? (
        <>
          <Input readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
          <p className="text-sm text-ink">
            Copy this link now. For your security it won&rsquo;t be shown again.
          </p>
        </>
      ) : (
        <p className="text-sm text-muted">
          {createdAt
            ? `You made a calendar link on ${createdAt.slice(0, 10)}. Make a new one if you lost it or shared it by mistake. The old link stops working.`
            : "You don't have a calendar link yet."}
        </p>
      )}
      <FieldError message={error} />
      <Button
        type="button"
        variant="outline"
        disabled={pending}
        onClick={() => {
          if (createdAt && !url && !window.confirm("Make a new link? Calendars using the old link stop updating.")) return;
          start(async () => {
            setError(null);
            const result = await createCalendarLinkAction();
            if (result.url) setUrl(result.url);
            else setError(result.error ?? "Could not make a calendar link.");
          });
        }}
      >
        {pending ? "Making link…" : createdAt || url ? "Make a new link" : "Make a calendar link"}
      </Button>
    </section>
  );
}
