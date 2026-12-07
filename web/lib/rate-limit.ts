import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

// Shared Postgres counters so a second app process sees the same limits.
// The client address is the last X-Forwarded-For hop, which is the one a
// reverse proxy appends, rather than the first value a caller can forge.

const WINDOW_MS = 15 * 60 * 1000;

export async function isRateLimited(key: string, limit: number, windowMs = WINDOW_MS) {
  const row = await prisma.authRateLimit.findUnique({ where: { key } });
  if (!row || row.resetAt.getTime() <= Date.now()) return false;
  return row.count >= limit;
}

// Prisma stores DateTime as UTC in a "timestamp without time zone" column.
// Raw SQL must do the same, whatever time zone the database session uses,
// or every counter would look expired (or stuck) by the server's UTC offset.
function upsertCount(key: string, windowMs: number) {
  const resetAt = new Date(Date.now() + windowMs).toISOString();
  const newReset = Prisma.sql`(${resetAt}::timestamptz AT TIME ZONE 'UTC')`;
  const now = Prisma.sql`(NOW() AT TIME ZONE 'UTC')`;
  return Prisma.sql`
    INSERT INTO "AuthRateLimit" ("key", "count", "resetAt")
    VALUES (${key}, 1, ${newReset})
    ON CONFLICT ("key") DO UPDATE
    SET
      "count" = CASE
        WHEN "AuthRateLimit"."resetAt" <= ${now} THEN 1
        ELSE "AuthRateLimit"."count" + 1
      END,
      "resetAt" = CASE
        WHEN "AuthRateLimit"."resetAt" <= ${now} THEN ${newReset}
        ELSE "AuthRateLimit"."resetAt"
      END
  `;
}

export async function hitRateLimit(key: string, windowMs = WINDOW_MS) {
  await prisma.$executeRaw(upsertCount(key, windowMs));
}

export async function resetRateLimit(key: string) {
  await prisma.authRateLimit.deleteMany({ where: { key } });
}

/**
 * Counts one attempt and says whether it is still within the limit, in one
 * atomic statement, so two requests at the same moment can't both slip past
 * the last free slot.
 */
export async function takeRateLimit(key: string, limit: number, windowMs = WINDOW_MS) {
  const rows = await prisma.$queryRaw<{ count: number }[]>(
    Prisma.sql`${upsertCount(key, windowMs)} RETURNING "count"`,
  );
  return Number(rows[0]?.count ?? 1) <= limit;
}
