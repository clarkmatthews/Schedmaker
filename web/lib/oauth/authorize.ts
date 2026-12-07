import { prisma } from "@/lib/db";
import { mcpResourceUrl, sameResource } from "@/lib/oauth/tokens";
import { parseScopes, type AgentScope } from "@/lib/oauth/scopes";

export type AuthorizeParams = {
  client_id?: string;
  redirect_uri?: string;
  response_type?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  state?: string;
  scope?: string;
  resource?: string;
};

export type ValidAuthorize = {
  kind: "ok";
  client: { id: string; clientId: string; name: string };
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
  resource: string;
  /** Scopes the app asked for; empty means it left the choice to the person. */
  requested: AgentScope[];
};

export type AuthorizeCheck =
  | ValidAuthorize
  /** Nothing safe to redirect to: show the error on the page. */
  | { kind: "fatal"; message: string }
  /** The redirect URI is trusted: send the error back to the app. */
  | { kind: "redirect"; url: string };

export function redirectWith(
  redirectUri: string,
  values: Record<string, string | null | undefined>,
) {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(values)) {
    if (value != null) url.searchParams.set(key, value);
  }
  return url.toString();
}

/** Checks an /oauth/authorize request against the registered client. */
export async function checkAuthorizeRequest(
  params: AuthorizeParams,
  origin: string,
): Promise<AuthorizeCheck> {
  const clientId = params.client_id ?? "";
  if (!clientId) return { kind: "fatal", message: "The app didn't say who it is (client_id is missing)." };
  const client = await prisma.oAuthClient.findUnique({
    where: { clientId },
    select: { id: true, clientId: true, name: true, redirectUris: true },
  });
  if (!client) return { kind: "fatal", message: "This app isn't registered. Try connecting again from the app." };

  let redirectUri = params.redirect_uri ?? "";
  if (!redirectUri && client.redirectUris.length === 1) redirectUri = client.redirectUris[0]!;
  if (!client.redirectUris.includes(redirectUri)) {
    return { kind: "fatal", message: "The app's return address doesn't match what it registered." };
  }

  const state = params.state ?? null;
  const fail = (error: string, description: string): AuthorizeCheck => ({
    kind: "redirect",
    url: redirectWith(redirectUri, { error, error_description: description, state, iss: origin }),
  });

  if (params.response_type !== "code") {
    return fail("unsupported_response_type", "Only response_type=code is supported.");
  }
  if (!params.code_challenge || params.code_challenge_method !== "S256") {
    return fail("invalid_request", "PKCE with code_challenge_method=S256 is required.");
  }
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(params.code_challenge)) {
    return fail("invalid_request", "code_challenge is not valid.");
  }
  const expected = mcpResourceUrl(origin);
  if (params.resource && !sameResource(params.resource, expected)) {
    return fail("invalid_target", "This server only issues tokens for its MCP endpoint.");
  }

  return {
    kind: "ok",
    client: { id: client.id, clientId: client.clientId, name: client.name },
    redirectUri,
    codeChallenge: params.code_challenge,
    state,
    resource: expected,
    requested: parseScopes(params.scope),
  };
}
