import { can, type CompanyAccess } from "@/lib/permissions";

export const AGENT_SCOPES = [
  {
    id: "schedule:own",
    label: "Read your own schedule",
    description: "Your published shifts, your availability, your jobs and the shift swap board.",
  },
  {
    id: "schedule:all",
    label: "Read all schedules and employees",
    description:
      "Every team's schedule, including drafts, plus the employee list and everyone's availability, as far as your role allows.",
  },
  {
    id: "availability:write",
    label: "Change your availability",
    description: "Add or remove times you can't work, and request days off.",
  },
  {
    id: "swaps:write",
    label: "Offer and pick up shifts",
    description:
      "Offer your shifts, ask for open shifts, and withdraw offers. If your role can approve swaps, also approve or deny requests.",
  },
] as const;

export type AgentScope = (typeof AGENT_SCOPES)[number]["id"];

export const ALL_SCOPE_IDS: AgentScope[] = AGENT_SCOPES.map((scope) => scope.id);

export function isAgentScope(value: string): value is AgentScope {
  return (ALL_SCOPE_IDS as string[]).includes(value);
}

/** Splits a space-separated scope string, keeping known scopes only. */
export function parseScopes(raw: string | null | undefined): AgentScope[] {
  if (!raw) return [];
  const seen = new Set<AgentScope>();
  for (const part of raw.split(/\s+/)) {
    if (isAgentScope(part)) seen.add(part);
  }
  return ALL_SCOPE_IDS.filter((id) => seen.has(id));
}

export type ScopeCompany = {
  availabilityEnabled: boolean;
  shiftSwapEnabled: boolean;
};

/**
 * Why this person can't use a scope in this company right now, or null if
 * they can. Checked when they approve an app and again on every tool call.
 */
export function scopeBlocker(
  scope: AgentScope,
  access: Pick<CompanyAccess, "support" | "permissions">,
  company: ScopeCompany,
): string | null {
  switch (scope) {
    case "schedule:own":
      return null;
    case "schedule:all":
      return can(access, "schedule", "edit")
        ? null
        : "Your role can't edit the schedule, so it can't read everyone's schedule.";
    case "availability:write":
      return company.availabilityEnabled ? null : "Availability is turned off for this company.";
    case "swaps:write":
      return company.shiftSwapEnabled ? null : "Shift Swap is turned off for this company.";
  }
}
