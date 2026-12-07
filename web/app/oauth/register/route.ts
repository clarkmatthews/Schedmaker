import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { hitRateLimit, isRateLimited } from "@/lib/rate-limit";
import { clientIp, corsPreflight, jsonResponse, oauthError } from "@/lib/oauth/tokens";
import { validRedirectUri } from "@/lib/oauth/clients";

const HOUR = 60 * 60 * 1000;

// RFC 7591 Dynamic Client Registration. Public clients only (PKCE, no secret).
export async function POST(req: Request) {
  const key = `oauth-register:${clientIp(req)}`;
  if (await isRateLimited(key, 20, HOUR)) {
    return oauthError("invalid_request", "Too many registrations. Try again later.", 429);
  }
  await hitRateLimit(key, HOUR);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return oauthError("invalid_client_metadata", "The body must be JSON.");
  }
  if (!body || typeof body !== "object") {
    return oauthError("invalid_client_metadata", "The body must be a JSON object.");
  }

  const uris = body.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10) {
    return oauthError("invalid_redirect_uri", "Give between 1 and 10 redirect_uris.");
  }
  const redirectUris: string[] = [];
  for (const uri of uris) {
    if (typeof uri !== "string" || !validRedirectUri(uri)) {
      return oauthError(
        "invalid_redirect_uri",
        "Each redirect URI must use https, or http on localhost, and have no fragment.",
      );
    }
    redirectUris.push(uri);
  }

  const method = body.token_endpoint_auth_method;
  if (method !== undefined && method !== "none") {
    return oauthError(
      "invalid_client_metadata",
      "Only public clients are supported: token_endpoint_auth_method must be none.",
    );
  }
  const grants = Array.isArray(body.grant_types) ? body.grant_types : ["authorization_code"];
  if (grants.some((grant) => grant !== "authorization_code" && grant !== "refresh_token")) {
    return oauthError("invalid_client_metadata", "Only authorization_code and refresh_token are supported.");
  }

  const rawName = typeof body.client_name === "string" ? body.client_name : "";
  const name = rawName.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80) || "Unnamed app";
  const clientId = `smk_client_${randomBytes(16).toString("base64url")}`;
  const client = await prisma.oAuthClient.create({
    data: { clientId, name, redirectUris },
  });

  return jsonResponse(
    {
      client_id: client.clientId,
      client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
      client_name: client.name,
      redirect_uris: client.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    201,
  );
}

export function OPTIONS() {
  return corsPreflight();
}
