import { ALL_SCOPE_IDS } from "@/lib/oauth/scopes";
import { corsPreflight, jsonResponse, mcpResourceUrl, requestOrigin } from "@/lib/oauth/tokens";

// RFC 9728 protected resource metadata for the MCP server. Served at both
// /.well-known/oauth-protected-resource and .../api/mcp, since clients try either.
export function GET(req: Request) {
  const origin = requestOrigin(req);
  return jsonResponse(
    {
      resource: mcpResourceUrl(origin),
      authorization_servers: [origin],
      scopes_supported: ALL_SCOPE_IDS,
      bearer_methods_supported: ["header"],
      resource_name: "Schedmaker",
    },
    200,
    { "Cache-Control": "public, max-age=3600" },
  );
}

export function OPTIONS() {
  return corsPreflight();
}
