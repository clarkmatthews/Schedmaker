import { ALL_SCOPE_IDS } from "@/lib/oauth/scopes";
import { corsPreflight, jsonResponse, requestOrigin } from "@/lib/oauth/tokens";

// RFC 8414 authorization server metadata for AI agents connecting over MCP.
export function GET(req: Request) {
  const origin = requestOrigin(req);
  return jsonResponse(
    {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ALL_SCOPE_IDS,
      client_id_metadata_document_supported: false,
    },
    200,
    { "Cache-Control": "public, max-age=3600" },
  );
}

export function OPTIONS() {
  return corsPreflight();
}
