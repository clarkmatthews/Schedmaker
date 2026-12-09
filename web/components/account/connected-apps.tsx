"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { revokeAgentConnectionAction } from "@/lib/actions/agents";
import { AGENT_SCOPES } from "@/lib/oauth/scopes";

type Row = {
  id: string;
  app: string;
  company: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
};

function day(iso: string | null) {
  return iso ? iso.slice(0, 10) : "never";
}

export function ConnectedApps({ rows }: { rows: Row[] }) {
  return (
    <section className="rounded-lg border border-border bg-white p-5">
      <h2 className="mb-1 text-lg font-semibold text-ink">Connected apps</h2>
      <p className="mb-4 text-sm text-muted">
        AI assistants you&rsquo;ve allowed to use Schedmaker as you. Revoke one to stop it right away.
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">You haven&rsquo;t connected any apps.</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((row) => (
            <ConnectedApp key={row.id} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ConnectedApp({ row }: { row: Row }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const labels = row.scopes.map((id) => AGENT_SCOPES.find((scope) => scope.id === id)?.label ?? id);
  return (
    <li className="flex items-start justify-between gap-4 py-3 text-sm">
      <div>
        <div className="font-medium text-ink">
          {row.app} <span className="font-normal text-muted">· {row.company}</span>
        </div>
        <div className="text-muted">{labels.join(", ")}</div>
        <div className="text-xs text-muted">
          Connected {day(row.createdAt)} · last used {day(row.lastUsedAt)}
        </div>
        <FieldError message={error} />
      </div>
      <Button
        type="button"
        variant="outline"
        className="px-3 py-1"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await revokeAgentConnectionAction(row.id);
            if ("error" in result && result.error) setError(result.error);
            else router.refresh();
          })
        }
      >
        {pending ? "Revoking…" : "Revoke"}
      </Button>
    </li>
  );
}
