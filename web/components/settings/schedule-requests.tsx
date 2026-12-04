"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { removeScheduleRequestAction } from "@/lib/actions/generator";
import { FieldError } from "@/components/ui/input";

/** Requests the schedule generator follows, with a way to stop one. */
export function ScheduleRequests({
  companyId,
  requests,
  canEdit,
}: {
  companyId: string;
  requests: { id: string; summary: string; sourceText: string }[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  return (
    <section className="space-y-2">
      <h3 className="text-base font-semibold text-ink">Requests</h3>
      <p className="text-sm text-muted">
        Time off, hour limits, requested shifts and staffing changes the generator follows. Managers add them from
        Generate week on the schedule.
      </p>
      {requests.length ? (
        <ul className="divide-y divide-border rounded-md border border-border text-sm">
          {requests.map((request) => (
            <li key={request.id} className="flex items-start justify-between gap-3 p-3">
              <span>
                <span className="block text-ink">{request.summary}</span>
                {request.sourceText ? (
                  <span className="mt-0.5 block text-xs text-muted">From: “{request.sourceText}”</span>
                ) : null}
              </span>
              {canEdit ? (
                <button
                  type="button"
                  className="shrink-0 text-xs text-red-600 hover:underline disabled:opacity-50"
                  disabled={pending === request.id}
                  onClick={async () => {
                    setPending(request.id);
                    const result = await removeScheduleRequestAction(companyId, request.id);
                    setPending(null);
                    if ("error" in result) setError(result.error ?? "Could not remove.");
                    else router.refresh();
                  }}
                >
                  Remove
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No active requests.</p>
      )}
      <FieldError message={error} />
    </section>
  );
}
