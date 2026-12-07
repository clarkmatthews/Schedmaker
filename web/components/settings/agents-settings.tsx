"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { Button } from "@/components/ui/button";
import { FieldError, Select } from "@/components/ui/input";
import {
  agentActivityAction,
  revokeAgentConnectionAction,
  setAgentsEnabledAction,
} from "@/lib/actions/agents";
import type { AgentActivityRow, AgentConnectionRow } from "@/lib/agents/activity";
import { AGENT_SCOPES } from "@/lib/oauth/scopes";

const STALE_MS = 5 * 60 * 1000;

const STATUS_LABEL: Record<string, string> = {
  running: "In progress",
  ok: "Done",
  denied: "Denied",
  error: "Error",
};

const STATUS_STYLE: Record<string, string> = {
  running: "bg-amber-100 text-amber-800",
  ok: "bg-emerald-100 text-emerald-800",
  denied: "bg-red-100 text-red-800",
  error: "bg-red-100 text-red-800",
};

function scopeLabel(id: string) {
  return AGENT_SCOPES.find((scope) => scope.id === id)?.label ?? id;
}

function when(iso: string | null, timezone: string) {
  if (!iso) return "Never";
  return formatInTimeZone(new Date(iso), timezone, "MMM d, h:mm a");
}

function elapsed(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function AgentsSettings({
  companyId,
  enabled,
  canEdit,
  mcpUrl,
  timezone,
  connections,
  people,
  initialActivity,
  renderedAt,
}: {
  companyId: string;
  enabled: boolean;
  canEdit: boolean;
  mcpUrl: string;
  timezone: string;
  connections: AgentConnectionRow[];
  people: { id: string; name: string }[];
  initialActivity: { rows: AgentActivityRow[]; hasMore: boolean };
  renderedAt: number;
}) {
  const router = useRouter();
  const [on, setOn] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [saving, startSaving] = useTransition();
  const [userId, setUserId] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [activity, setActivity] = useState(initialActivity);
  const [loading, startLoading] = useTransition();
  const [now, setNow] = useState(renderedAt);

  const anyRunning = activity.rows.some((row) => row.status === "running");
  useEffect(() => {
    if (!anyRunning) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [anyRunning]);

  function load(next: { userId?: string; status?: string; page?: number } = {}) {
    const filters = { userId, status, page, ...next };
    startLoading(async () => {
      const result = await agentActivityAction(companyId, filters);
      if ("error" in result && result.error) {
        setError(result.error);
        return;
      }
      if ("rows" in result) {
        setActivity({ rows: result.rows, hasMore: result.hasMore });
        setPage(result.page);
        setNow(Date.now());
      }
    });
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={on}
            disabled={!canEdit || saving}
            onChange={(event) => {
              const next = event.target.checked;
              setOn(next);
              setError(null);
              startSaving(async () => {
                const result = await setAgentsEnabledAction(companyId, next);
                if ("error" in result && result.error) {
                  setOn(!next);
                  setError(result.error);
                } else {
                  router.refresh();
                }
              });
            }}
          />
          <span>
            <span className="block font-medium text-ink">Allow AI agent connections</span>
            <span className="block text-muted">
              People in this company can connect an AI assistant, such as Claude, to Schedmaker. Each person signs
              in and chooses what the assistant may do, and it can never do more than their role allows. Turning
              this off stops every connected assistant right away.
            </span>
          </span>
        </label>
        <FieldError message={error} />

        <div className="rounded-md border border-border bg-black/[0.02] p-3 text-sm">
          <div className="mb-1 font-medium text-ink">MCP server URL</div>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-white px-2 py-1 text-xs">{mcpUrl}</code>
            <Button
              type="button"
              variant="outline"
              className="px-3 py-1"
              onClick={async () => {
                await navigator.clipboard.writeText(mcpUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p className="mt-2 text-muted">
            In Claude: Settings → Connectors → Add custom connector, paste this URL, then sign in to Schedmaker
            and approve. Other assistants that support MCP with OAuth work the same way.
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="font-semibold text-ink">Connected agents</h3>
        {connections.length === 0 ? (
          <p className="text-sm text-muted">No one has connected an assistant yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-muted">
                <tr>
                  <th className="py-2 pr-3">Person</th>
                  <th className="py-2 pr-3">App</th>
                  <th className="py-2 pr-3">May</th>
                  <th className="py-2 pr-3">Connected</th>
                  <th className="py-2 pr-3">Last used</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {connections.map((row) => (
                  <ConnectionRow key={row.id} row={row} timezone={timezone} canEdit={canEdit} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-end gap-2">
          <h3 className="mr-auto font-semibold text-ink">Activity</h3>
          <Select
            aria-label="Person"
            className="w-auto"
            value={userId}
            onChange={(event) => {
              setUserId(event.target.value);
              load({ userId: event.target.value, page: 0 });
            }}
          >
            <option value="">Everyone</option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Status"
            className="w-auto"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              load({ status: event.target.value, page: 0 });
            }}
          >
            <option value="">Any status</option>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Button type="button" variant="outline" disabled={loading} onClick={() => load()}>
            {loading ? "Loading…" : "Refresh"}
          </Button>
        </div>
        {activity.rows.length === 0 ? (
          <p className="text-sm text-muted">Nothing yet. Every call an assistant makes shows up here.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-muted">
                <tr>
                  <th className="py-2 pr-3">When</th>
                  <th className="py-2 pr-3">Person</th>
                  <th className="py-2 pr-3">App</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2">Result</th>
                </tr>
              </thead>
              <tbody>
                {activity.rows.map((row) => {
                  const age = now - new Date(row.startedAt).getTime();
                  const stale = row.status === "running" && age > STALE_MS;
                  return (
                    <tr key={row.id} className="border-t border-border align-top">
                      <td className="whitespace-nowrap py-2 pr-3">{when(row.startedAt, timezone)}</td>
                      <td className="py-2 pr-3">{row.person}</td>
                      <td className="py-2 pr-3">{row.app}</td>
                      <td className="py-2 pr-3">
                        <code className="text-xs">{row.tool}</code>
                        {row.summary ? (
                          <div className="max-w-xs truncate text-xs text-muted" title={row.summary}>
                            {row.summary}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2">
                        <span
                          className={`rounded px-2 py-0.5 text-xs font-medium ${
                            stale ? "bg-black/5 text-muted" : (STATUS_STYLE[row.status] ?? "")
                          }`}
                        >
                          {stale
                            ? "No result"
                            : row.status === "running"
                              ? `In progress · ${elapsed(age)}`
                              : (STATUS_LABEL[row.status] ?? row.status)}
                        </span>
                        {row.durationMs != null && row.status !== "running" ? (
                          <span className="ml-2 text-xs text-muted">{elapsed(row.durationMs)}</span>
                        ) : null}
                        {row.message ? <div className="mt-1 text-xs text-muted">{row.message}</div> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="outline" disabled={loading || page === 0} onClick={() => load({ page: page - 1 })}>
            Newer
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={loading || !activity.hasMore}
            onClick={() => load({ page: page + 1 })}
          >
            Older
          </Button>
        </div>
      </section>
    </div>
  );
}

function ConnectionRow({
  row,
  timezone,
  canEdit,
}: {
  row: AgentConnectionRow;
  timezone: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <tr className="border-t border-border align-top">
      <td className="py-2 pr-3">{row.person}</td>
      <td className="py-2 pr-3">{row.app}</td>
      <td className="py-2 pr-3 text-xs">{row.scopes.map(scopeLabel).join(", ")}</td>
      <td className="whitespace-nowrap py-2 pr-3">{when(row.createdAt, timezone)}</td>
      <td className="whitespace-nowrap py-2 pr-3">{when(row.lastUsedAt, timezone)}</td>
      <td className="py-2 text-right">
        {canEdit ? (
          <Button
            type="button"
            variant="outline"
            className="px-3 py-1"
            disabled={pending}
            onClick={() => {
              if (!window.confirm(`Revoke ${row.app} for ${row.person}? It stops working right away.`)) return;
              start(async () => {
                const result = await revokeAgentConnectionAction(row.id);
                if ("error" in result && result.error) setError(result.error);
                else router.refresh();
              });
            }}
          >
            {pending ? "Revoking…" : "Revoke"}
          </Button>
        ) : null}
        <FieldError message={error} />
      </td>
    </tr>
  );
}
