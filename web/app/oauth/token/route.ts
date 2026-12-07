import { prisma } from "@/lib/db";
import { hitRateLimit, isRateLimited } from "@/lib/rate-limit";
import {
  clientIp,
  corsPreflight,
  hashToken,
  issueTokens,
  jsonResponse,
  oauthError,
  pkceMatches,
  readParams,
  revokeConnection,
  sameResource,
} from "@/lib/oauth/tokens";

const WINDOW = 15 * 60 * 1000;

export async function POST(req: Request) {
  const key = `oauth-token:${clientIp(req)}`;
  if (await isRateLimited(key, 60, WINDOW)) {
    return oauthError("invalid_request", "Too many requests. Try again in a few minutes.", 429);
  }
  await hitRateLimit(key, WINDOW);

  const params = await readParams(req);
  if (params.client_secret) {
    return oauthError("invalid_client", "This server only supports public clients.", 401);
  }
  if (params.grant_type === "authorization_code") return exchangeCode(params);
  if (params.grant_type === "refresh_token") return refresh(params);
  return oauthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
}

async function exchangeCode(params: Record<string, string>) {
  const { code, redirect_uri, client_id, code_verifier, resource } = params;
  if (!code || !redirect_uri || !client_id || !code_verifier) {
    return oauthError("invalid_request", "code, redirect_uri, client_id and code_verifier are required.");
  }
  const row = await prisma.oAuthCode.findUnique({
    where: { codeHash: hashToken(code) },
    include: { connection: { include: { client: true } } },
  });
  if (!row) return oauthError("invalid_grant", "That code is not valid.");
  if (row.usedAt) {
    // A code used twice may have been stolen: end the whole grant.
    await revokeConnection(row.connectionId, null);
    return oauthError("invalid_grant", "That code was already used.");
  }
  if (row.expiresAt.getTime() <= Date.now()) return oauthError("invalid_grant", "That code has expired.");
  if (row.connection.client.clientId !== client_id) {
    return oauthError("invalid_grant", "That code was issued to another app.");
  }
  if (row.redirectUri !== redirect_uri) return oauthError("invalid_grant", "redirect_uri does not match.");
  if (resource && !sameResource(resource, row.resource)) {
    return oauthError("invalid_target", "resource does not match the authorization request.");
  }
  if (!pkceMatches(code_verifier, row.codeChallenge)) {
    return oauthError("invalid_grant", "code_verifier does not match.");
  }
  if (row.connection.revokedAt) return oauthError("invalid_grant", "This connection was revoked.");

  const result = await prisma.$transaction(async (tx) => {
    const claimed = await tx.oAuthCode.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) return null;
    return issueTokens(tx, row.connection, row.resource);
  });
  if (!result) return oauthError("invalid_grant", "That code was already used.");
  await prisma.oAuthClient.update({
    where: { id: row.connection.clientId },
    data: { lastUsedAt: new Date() },
  });
  return jsonResponse(result.tokens);
}

async function refresh(params: Record<string, string>) {
  const { refresh_token, client_id } = params;
  if (!refresh_token || !client_id) {
    return oauthError("invalid_request", "refresh_token and client_id are required.");
  }
  const row = await prisma.oAuthToken.findUnique({
    where: { tokenHash: hashToken(refresh_token) },
    include: { connection: { include: { client: true, company: { select: { agentsEnabled: true } } } } },
  });
  if (!row || row.kind !== "refresh") return oauthError("invalid_grant", "That refresh token is not valid.");
  if (row.connection.client.clientId !== client_id) {
    return oauthError("invalid_grant", "That refresh token was issued to another app.");
  }
  if (row.replacedById || row.revokedAt) {
    // An old refresh token came back: someone may have copied it. End the grant.
    if (row.replacedById) await revokeConnection(row.connectionId, null);
    return oauthError("invalid_grant", "That refresh token is no longer valid.");
  }
  if (row.expiresAt.getTime() <= Date.now()) return oauthError("invalid_grant", "That refresh token has expired.");
  if (row.connection.revokedAt) return oauthError("invalid_grant", "This connection was revoked.");
  if (!row.connection.company.agentsEnabled) {
    return oauthError("invalid_grant", "AI agent connections are turned off for this company.");
  }

  const result = await prisma.$transaction(async (tx) => {
    const issued = await issueTokens(tx, row.connection, row.resource);
    const replaced = await tx.oAuthToken.updateMany({
      where: { id: row.id, replacedById: null, revokedAt: null },
      data: { replacedById: issued.refreshId, revokedAt: new Date() },
    });
    if (replaced.count !== 1) throw new Error("refresh-race");
    return issued;
  }).catch((error: unknown) => {
    if (error instanceof Error && error.message === "refresh-race") return null;
    throw error;
  });
  if (!result) return oauthError("invalid_grant", "That refresh token is no longer valid.");
  await prisma.oAuthClient.update({
    where: { id: row.connection.clientId },
    data: { lastUsedAt: new Date() },
  });
  return jsonResponse(result.tokens);
}

export function OPTIONS() {
  return corsPreflight();
}
