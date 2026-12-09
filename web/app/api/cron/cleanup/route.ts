import { createHash, timingSafeEqual } from "node:crypto";
import { subDays } from "date-fns";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

// Vercel Cron calls this once a day (see vercel.json) with
// "Authorization: Bearer <CRON_SECRET>". It removes rows that are no longer
// useful so these tables don't grow forever.

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = request.headers.get("authorization") ?? "";
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const dayAgo = subDays(now, 1);
  const monthAgo = subDays(now, 30);

  // Separate statements, not one transaction: each delete is independent,
  // and short statements don't hold locks while the others run.
  const [codes, tokens, agentLogs, rateLimits, emailTokens, mmsShares, clients] =
    await Promise.all([
      prisma.oAuthCode.deleteMany({
        where: { OR: [{ expiresAt: { lt: dayAgo } }, { usedAt: { lt: dayAgo } }] },
      }),
      prisma.oAuthToken.deleteMany({
        where: { OR: [{ expiresAt: { lt: monthAgo } }, { revokedAt: { lt: monthAgo } }] },
      }),
      prisma.agentActionLog.deleteMany({ where: { startedAt: { lt: subDays(now, 180) } } }),
      prisma.authRateLimit.deleteMany({ where: { resetAt: { lt: now } } }),
      prisma.emailToken.deleteMany({ where: { expiresAt: { lt: dayAgo } } }),
      prisma.mmsScheduleShare.deleteMany({ where: { expiresAt: { lt: dayAgo } } }),
      // Apps that registered but nobody ever connected.
      prisma.oAuthClient.deleteMany({
        where: { createdAt: { lt: monthAgo }, connections: { none: {} } },
      }),
    ]);

  return NextResponse.json({
    deleted: {
      oauthCodes: codes.count,
      oauthTokens: tokens.count,
      agentLogs: agentLogs.count,
      rateLimits: rateLimits.count,
      emailTokens: emailTokens.count,
      mmsShares: mmsShares.count,
      oauthClients: clients.count,
    },
  });
}
