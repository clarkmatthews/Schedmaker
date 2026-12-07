import { prisma } from "@/lib/db";
import {
  corsPreflight,
  hashToken,
  jsonResponse,
  oauthError,
  readParams,
  revokeConnection,
} from "@/lib/oauth/tokens";

// RFC 7009. Revoking a refresh token ends the whole connection; revoking an
// access token ends only that token. Unknown tokens still get 200.
export async function POST(req: Request) {
  const params = await readParams(req);
  if (!params.token) return oauthError("invalid_request", "token is required.");
  const row = await prisma.oAuthToken.findUnique({
    where: { tokenHash: hashToken(params.token) },
    include: { connection: { include: { client: { select: { clientId: true } } } } },
  });
  if (row && (!params.client_id || row.connection.client.clientId === params.client_id)) {
    if (row.kind === "refresh") {
      await revokeConnection(row.connectionId, row.connection.userId);
    } else {
      await prisma.oAuthToken.updateMany({
        where: { id: row.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  }
  return jsonResponse({});
}

export function OPTIONS() {
  return corsPreflight();
}
