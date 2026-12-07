import { createMcpHandler, withMcpAuth } from "mcp-handler";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { agentAccess } from "@/lib/oauth/access";
import { corsPreflight, CORS_HEADERS, mcpResourceUrl, requestOrigin, verifyAccessToken } from "@/lib/oauth/tokens";
import { registerAgentTools } from "@/lib/mcp/tools";
import type { AgentContext } from "@/lib/mcp/log";

// The MCP server for AI agents (streamable HTTP, stateless). Each request
// carries an OAuth access token; the tools offered depend on what the person
// approved and on their role right now.

export const maxDuration = 60;

const INSTRUCTIONS =
  "Schedmaker is a restaurant scheduling app. You act as one person in one company, with what they approved and what their role allows. " +
  "Dates and times are in the company's time zone (see get_my_profile). Use YYYY-MM-DD dates and HH:mm times. " +
  "Changes take effect right away and are visible to managers, so confirm with the person before changing availability or swapping shifts.";

async function verifyToken(req: Request, bearer?: string): Promise<AuthInfo | undefined> {
  if (!bearer) return undefined;
  const resource = mcpResourceUrl(requestOrigin(req));
  const token = await verifyAccessToken(bearer, resource);
  if (!token) return undefined;
  let context: AgentContext;
  try {
    const { company, access } = await agentAccess(token.userId, token.companyId);
    context = { auth: token, company, access };
  } catch {
    return undefined;
  }
  return {
    token: bearer,
    clientId: token.clientId,
    scopes: token.scopes,
    expiresAt: Math.floor(token.expiresAt.getTime() / 1000),
    resource: new URL(resource),
    extra: { context },
  };
}

const authed = withMcpAuth(
  async (req: Request) => {
    const info = (req as Request & { auth?: AuthInfo }).auth;
    const context = info?.extra?.context as AgentContext | undefined;
    if (!context) return new Response("Unauthorized", { status: 401 });
    const handler = createMcpHandler((server) => registerAgentTools(server, context), {
      serverInfo: { name: "Schedmaker", version: "1.0.0" },
      instructions: INSTRUCTIONS,
    });
    return handler(req);
  },
  verifyToken,
  { required: true, resourceMetadataPath: "/.well-known/oauth-protected-resource/api/mcp" },
);

async function handle(req: Request) {
  const response = await authed(req);
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    if (!headers.has(key)) headers.set(key, value);
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export { handle as GET, handle as POST, handle as DELETE };

export function OPTIONS() {
  return corsPreflight();
}
