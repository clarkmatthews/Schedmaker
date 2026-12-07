import { prisma } from "@/lib/db";
import { ActionError, canEnterCompany, getCompanyAccess, type CompanyAccess } from "@/lib/permissions";
import { AGENT_SCOPES, scopeBlocker, type AgentScope } from "@/lib/oauth/scopes";

export type AgentCompany = {
  id: string;
  name: string;
  agentsEnabled: boolean;
  availabilityEnabled: boolean;
  shiftSwapEnabled: boolean;
  defaultTimezone: string;
  defaultDayWeekStarts: string;
};

/**
 * The person's current access in a company for agent use. Throws when the
 * company is gone, agent connections are off, or the person no longer
 * belongs to it.
 */
export async function agentAccess(
  userId: string,
  companyId: string,
): Promise<{ company: AgentCompany; access: CompanyAccess }> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: {
      id: true,
      name: true,
      archived: true,
      agentsEnabled: true,
      availabilityEnabled: true,
      shiftSwapEnabled: true,
      defaultTimezone: true,
      defaultDayWeekStarts: true,
    },
  });
  if (!company || company.archived) throw new ActionError("Company not found.");
  if (!company.agentsEnabled) {
    throw new ActionError("AI agent connections are turned off for this company.");
  }
  const [access, directory] = await Promise.all([
    getCompanyAccess(userId, companyId),
    prisma.directory.findUnique({
      where: { companyId_userId: { companyId, userId } },
      select: { deactivated: true },
    }),
  ]);
  if (!canEnterCompany(access) || (directory?.deactivated && !access.support)) {
    throw new ActionError("You no longer belong to this company.");
  }
  return {
    company: { ...company, defaultTimezone: company.defaultTimezone || "UTC" },
    access,
  };
}

export function scopeBlockers(access: CompanyAccess, company: AgentCompany) {
  return Object.fromEntries(
    AGENT_SCOPES.map((scope) => [scope.id, scopeBlocker(scope.id, access, company)]),
  ) as Record<AgentScope, string | null>;
}
