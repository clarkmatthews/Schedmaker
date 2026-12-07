"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Label, Select } from "@/components/ui/input";
import { approveAgentAction } from "@/lib/actions/agents";

type ScopeInfo = { id: string; label: string; description: string };
type CompanyOption = { id: string; name: string; blockers: Record<string, string | null> };

export function ConsentForm({
  params,
  clientName,
  redirectHost,
  userName,
  companies,
  scopes,
  requested,
  denyUrl,
}: {
  params: Record<string, string>;
  clientName: string;
  redirectHost: string;
  userName: string;
  companies: CompanyOption[];
  scopes: ScopeInfo[];
  requested: string[];
  denyUrl: string;
}) {
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? "");
  const company = companies.find((item) => item.id === companyId);
  const offered = useMemo(
    () => scopes.filter((scope) => requested.length === 0 || requested.includes(scope.id)),
    [scopes, requested],
  );
  const [checked, setChecked] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(offered.map((scope) => [scope.id, scope.id === "schedule:own" || requested.includes(scope.id)])),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (companies.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-ink">Connect {clientName}</h1>
        <p className="text-sm text-muted">
          None of your companies allow AI agent connections. Ask an administrator to turn on
          <strong> Allow AI agent connections</strong> in Settings → AI agents.
        </p>
        <a href={denyUrl} className="inline-block text-sm text-teal hover:underline">
          Go back to the app
        </a>
      </div>
    );
  }

  return (
    <form
      className="space-y-6"
      action={async (formData) => {
        setPending(true);
        setError(null);
        const result = await approveAgentAction(formData);
        if (result.url) {
          window.location.assign(result.url);
          return;
        }
        setError(result.error ?? "Could not connect the app.");
        setPending(false);
      }}
    >
      {Object.entries(params).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      <div>
        <h1 className="mb-2 text-2xl font-bold text-ink">Connect {clientName}</h1>
        <p className="text-sm text-muted">
          <strong className="text-ink">{clientName}</strong> wants to use Schedmaker as {userName}. After you
          approve, you go back to <strong className="text-ink">{redirectHost}</strong>. Only approve apps you
          trust. Everything the app does is logged and your administrators can see it.
        </p>
        <p className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-muted">
          Schedmaker has not checked this app. The app chose the name &ldquo;{clientName}&rdquo; itself, so
          check that <strong className="text-ink">{redirectHost}</strong> is the address you expect before
          you approve.
        </p>
      </div>

      <div>
        <Label htmlFor="companyId">Company</Label>
        <Select
          id="companyId"
          name="companyId"
          value={companyId}
          onChange={(event) => setCompanyId(event.target.value)}
        >
          {companies.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </Select>
      </div>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold text-ink">The app may</legend>
        {offered.map((scope) => {
          const blocked = company?.blockers[scope.id] ?? null;
          return (
            <label
              key={scope.id}
              className={`flex items-start gap-3 rounded-md border border-border bg-white p-3 text-sm ${
                blocked ? "opacity-60" : ""
              }`}
            >
              <input
                type="checkbox"
                name="scopes"
                value={scope.id}
                className="mt-1"
                disabled={Boolean(blocked)}
                checked={!blocked && Boolean(checked[scope.id])}
                onChange={(event) => setChecked((prev) => ({ ...prev, [scope.id]: event.target.checked }))}
              />
              <span>
                <span className="block font-medium text-ink">{scope.label}</span>
                <span className="block text-muted">{blocked ?? scope.description}</span>
              </span>
            </label>
          );
        })}
        <p className="text-xs text-muted">
          The app can never do more than your role allows, even if you approve more here.
        </p>
      </fieldset>

      <FieldError message={error} />
      <div className="flex gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Connecting…" : "Approve"}
        </Button>
        <a
          href={denyUrl}
          className="inline-flex items-center justify-center rounded-md border border-border bg-white px-4 py-2 text-sm font-semibold text-ink hover:bg-black/5"
        >
          Deny
        </a>
      </div>
    </form>
  );
}
