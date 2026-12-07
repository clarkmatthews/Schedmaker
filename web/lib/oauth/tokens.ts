import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { parseScopes, type AgentScope } from "@/lib/oauth/scopes";

export const ACCESS_TOKEN_SECONDS = 60 * 60;
export const REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60;
export const CODE_SECONDS = 10 * 60;

export const MCP_PATH = "/api/mcp";

type Db = Prisma.TransactionClient | typeof prisma;

/** The public origin of this request, as the client sees it. */
export function requestOrigin(req: Request) {
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwardedHost) {
    const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
    return `${proto}://${forwardedHost}`;
  }
  return new URL(req.url).origin;
}

export function mcpResourceUrl(origin: string) {
  return `${origin}${MCP_PATH}`;
}

export function randomToken(prefix: string) {
  return `${prefix}_${randomBytes(32).toString("base64url")}`;
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** PKCE S256: base64url(sha256(verifier)) must equal the challenge. */
export function pkceMatches(verifier: string, challenge: string) {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  const computed = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const expected = Buffer.from(challenge);
  return computed.length === expected.length && timingSafeEqual(computed, expected);
}

/** Resource indicators compare without a trailing slash. */
export function sameResource(a: string, b: string) {
  return a.replace(/\/+$/, "") === b.replace(/\/+$/, "");
}

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, WWW-Authenticate",
  "Access-Control-Max-Age": "86400",
};

export function corsPreflight() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export function jsonResponse(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      Pragma: "no-cache",
      ...extra,
    },
  });
}

export function oauthError(error: string, description: string, status = 400) {
  return jsonResponse({ error, error_description: description }, status);
}

/** Reads a form-encoded or JSON body into plain strings. */
export async function readParams(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get("content-type") ?? "";
  const out: Record<string, string> = {};
  try {
    if (type.includes("application/json")) {
      const body = (await req.json()) as Record<string, unknown>;
      for (const [key, value] of Object.entries(body ?? {})) {
        if (typeof value === "string") out[key] = value;
      }
    } else {
      const text = await req.text();
      for (const [key, value] of new URLSearchParams(text)) out[key] = value;
    }
  } catch {
    // An unreadable body is treated as empty; the caller reports what's missing.
  }
  return out;
}

export function clientIp(req: Request) {
  const forwarded = req.headers
    .get("x-forwarded-for")
    ?.split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return forwarded?.at(-1) || req.headers.get("x-real-ip") || "unknown";
}

export type IssuedTokens = {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
};

/** Creates a new access and refresh token for a connection. */
export async function issueTokens(
  db: Db,
  connection: { id: string; scopes: string[] },
  resource: string,
) {
  const access = randomToken("smk_at");
  const refresh = randomToken("smk_rt");
  const now = Date.now();
  await db.oAuthToken.create({
    data: {
      connectionId: connection.id,
      kind: "access",
      tokenHash: hashToken(access),
      resource,
      expiresAt: new Date(now + ACCESS_TOKEN_SECONDS * 1000),
    },
  });
  const refreshRow = await db.oAuthToken.create({
    data: {
      connectionId: connection.id,
      kind: "refresh",
      tokenHash: hashToken(refresh),
      resource,
      expiresAt: new Date(now + REFRESH_TOKEN_SECONDS * 1000),
    },
  });
  const tokens: IssuedTokens = {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_SECONDS,
    refresh_token: refresh,
    scope: connection.scopes.join(" "),
  };
  return { tokens, refreshId: refreshRow.id };
}

/** Revokes a connection and every token it has. */
export async function revokeConnection(connectionId: string, revokedById: string | null) {
  const now = new Date();
  await prisma.$transaction([
    prisma.agentConnection.updateMany({
      where: { id: connectionId, revokedAt: null },
      data: { revokedAt: now, revokedById },
    }),
    prisma.oAuthToken.updateMany({
      where: { connectionId, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);
}

export type AgentAuth = {
  connectionId: string;
  userId: string;
  companyId: string;
  clientName: string;
  scopes: AgentScope[];
};

export type VerifiedAccessToken = AgentAuth & { expiresAt: Date; clientId: string };

/**
 * Looks up an access token. Returns null when it is unknown, expired,
 * revoked, for another resource, or when the person, company or connection
 * no longer allows agent access.
 */
export async function verifyAccessToken(
  token: string,
  expectedResource: string,
): Promise<VerifiedAccessToken | null> {
  if (!token.startsWith("smk_at_")) return null;
  const row = await prisma.oAuthToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      connection: {
        include: {
          client: { select: { clientId: true, name: true } },
          company: { select: { agentsEnabled: true, archived: true } },
          user: { select: { confirmedAndActive: true } },
        },
      },
    },
  });
  if (!row || row.kind !== "access" || row.revokedAt) return null;
  if (row.expiresAt.getTime() <= Date.now()) return null;
  if (!sameResource(row.resource, expectedResource)) return null;
  const connection = row.connection;
  if (connection.revokedAt) return null;
  if (!connection.company.agentsEnabled || connection.company.archived) return null;
  if (!connection.user.confirmedAndActive) return null;
  return {
    connectionId: connection.id,
    userId: connection.userId,
    companyId: connection.companyId,
    clientName: connection.client.name,
    clientId: connection.client.clientId,
    scopes: parseScopes(connection.scopes.join(" ")),
    expiresAt: row.expiresAt,
  };
}

/** The public origin from request headers, for pages and server actions. */
export function headersOrigin(h: Headers) {
  const forwardedHost = h.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || h.get("host");
  if (!host) return null;
  const proto =
    h.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
  return `${proto}://${host}`;
}
