"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { ActionError, requirePermission, requireSession } from "@/lib/permissions";
import { agentAccess, scopeBlockers } from "@/lib/oauth/access";
import { checkAuthorizeRequest, redirectWith, type AuthorizeParams } from "@/lib/oauth/authorize";
import { CODE_SECONDS, hashToken, headersOrigin, randomToken, revokeConnection } from "@/lib/oauth/tokens";
import { parseScopes } from "@/lib/oauth/scopes";
import { loadAgentActivity, type AgentActivityFilters } from "@/lib/agents/activity";
import { recordAudit } from "@/lib/audit";

const PARAM_KEYS: (keyof AuthorizeParams)[] = [
  "client_id",
  "redirect_uri",
  "response_type",
  "code_challenge",
  "code_challenge_method",
  "state",
  "scope",
  "resource",
];

function readAuthorizeParams(formData: FormData): AuthorizeParams {
  const params: AuthorizeParams = {};
  for (const key of PARAM_KEYS) {
    const value = formData.get(key);
    if (typeof value === "string" && value) params[key] = value;
  }
  return params;
}

/** The person approved an app on the consent screen. Returns where to send the browser. */
export async function approveAgentAction(formData: FormData): Promise<{ url?: string; error?: string }> {
  try {
    const actor = await requireSession();
    const origin = headersOrigin(await headers());
    if (!origin) return { error: "Could not tell which address this request came to." };
    const check = await checkAuthorizeRequest(readAuthorizeParams(formData), origin);
    if (check.kind === "fatal") return { error: check.message };
    if (check.kind === "redirect") return { url: check.url };

    const companyId = String(formData.get("companyId") ?? "");
    if (!companyId) return { error: "Choose a company." };
    const auditActorId = actor.id;
    const { company, access } = await agentAccess(actor.id, companyId);
    const blockers = scopeBlockers(access, company);
    const chosen = parseScopes(formData.getAll("scopes").map(String).join(" "));
    const allowed = chosen.filter(
      (scope) => !blockers[scope] && (check.requested.length === 0 || check.requested.includes(scope)),
    );
    if (allowed.length === 0) return { error: "Choose at least one thing the app may do." };

    const code = randomToken("smk_code");
    await prisma.$transaction(async (tx) => {
      const connection = await tx.agentConnection.create({
        data: {
          clientId: check.client.id,
          userId: actor.id,
          companyId: company.id,
          scopes: allowed,
        },
      });
      await tx.oAuthCode.create({
        data: {
          codeHash: hashToken(code),
          connectionId: connection.id,
          redirectUri: check.redirectUri,
          codeChallenge: check.codeChallenge,
          resource: check.resource,
          expiresAt: new Date(Date.now() + CODE_SECONDS * 1000),
        },
      });
    });
    await recordAudit({
      companyId: company.id,
      actorId: auditActorId,
      targetUserId: auditActorId,
      action: "agents.connected",
      summary: `${check.client.name} (${new URL(check.redirectUri).host || "app"}): ${allowed.join(", ")}`,
    });
    revalidatePath(`/app/companies/${company.id}/settings`);
    return { url: redirectWith(check.redirectUri, { code, state: check.state, iss: origin }) };
  } catch (error) {
    if (error instanceof ActionError) return { error: error.message };
    console.error(error);
    return { error: "Could not connect the app." };
  }
}

export async function setAgentsEnabledAction(companyId: string, enabled: boolean) {
  try {
    const { user } = await requirePermission(companyId, "agents", "edit");
    await prisma.company.update({ where: { id: companyId }, data: { agentsEnabled: enabled } });
    await recordAudit({ companyId, actorId: user.id, action: enabled ? "agents.enabled" : "agents.disabled" });
    revalidatePath(`/app/companies/${companyId}/settings`);
    return { ok: true as const };
  } catch (error) {
    if (error instanceof ActionError) return { error: error.message };
    return { error: "Could not save that setting." };
  }
}

/** People can revoke their own connections; AI agents editors can revoke any in their company. */
export async function revokeAgentConnectionAction(connectionId: string) {
  try {
    const actor = await requireSession();
    const connection = await prisma.agentConnection.findUnique({
      where: { id: connectionId },
      select: { id: true, userId: true, companyId: true },
    });
    if (!connection) return { error: "That connection is no longer there." };
    if (connection.userId !== actor.id) {
      await requirePermission(connection.companyId, "agents", "edit");
    }
    await revokeConnection(connection.id, actor.id);
    await recordAudit({
      companyId: connection.companyId,
      actorId: actor.id,
      targetUserId: connection.userId,
      action: "agents.connection_revoked",
    });
    revalidatePath(`/app/companies/${connection.companyId}/settings`);
    revalidatePath("/account");
    return { ok: true as const };
  } catch (error) {
    if (error instanceof ActionError) return { error: error.message };
    return { error: "Could not revoke that connection." };
  }
}

export async function agentActivityAction(companyId: string, filters: AgentActivityFilters) {
  try {
    await requirePermission(companyId, "agents", "view");
    return { ok: true as const, ...(await loadAgentActivity(companyId, filters)) };
  } catch (error) {
    if (error instanceof ActionError) return { error: error.message };
    return { error: "Could not load the activity log." };
  }
}
