import { prisma } from "@/lib/db";

export const ACTIVITY_PAGE_SIZE = 50;
export const ACTIVITY_STATUSES = ["running", "ok", "denied", "error"] as const;
export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];

export type AgentActivityFilters = {
  userId?: string;
  status?: string;
  page?: number;
};

export type AgentActivityRow = {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  person: string;
  app: string;
  tool: string;
  summary: string;
  status: string;
  message: string;
};

export type AgentConnectionRow = {
  id: string;
  userId: string;
  person: string;
  app: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
};

export async function loadAgentActivity(companyId: string, filters: AgentActivityFilters) {
  const page = Math.max(0, Math.floor(filters.page ?? 0));
  const status = ACTIVITY_STATUSES.find((value) => value === filters.status);
  const rows = await prisma.agentActionLog.findMany({
    where: {
      companyId,
      ...(filters.userId ? { userId: filters.userId } : {}),
      ...(status ? { status } : {}),
    },
    include: { user: { select: { name: true, email: true } } },
    orderBy: { startedAt: "desc" },
    skip: page * ACTIVITY_PAGE_SIZE,
    take: ACTIVITY_PAGE_SIZE + 1,
  });
  return {
    page,
    hasMore: rows.length > ACTIVITY_PAGE_SIZE,
    rows: rows.slice(0, ACTIVITY_PAGE_SIZE).map(
      (row): AgentActivityRow => ({
        id: row.id,
        startedAt: row.startedAt.toISOString(),
        finishedAt: row.finishedAt?.toISOString() ?? null,
        durationMs: row.durationMs,
        person: row.user.name || row.user.email,
        app: row.clientName,
        tool: row.tool,
        summary: row.summary,
        status: row.status,
        message: row.message,
      }),
    ),
  };
}

/** Live (not revoked) connections in a company, newest first. */
export async function loadAgentConnections(companyId: string): Promise<AgentConnectionRow[]> {
  const rows = await prisma.agentConnection.findMany({
    where: { companyId, revokedAt: null },
    include: {
      user: { select: { name: true, email: true } },
      client: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    person: row.user.name || row.user.email,
    app: row.client.name,
    scopes: row.scopes,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  }));
}

/** One person's live connections across companies, for My account. */
export async function loadMyConnections(userId: string) {
  const rows = await prisma.agentConnection.findMany({
    where: { userId, revokedAt: null },
    include: {
      client: { select: { name: true } },
      company: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((row) => ({
    id: row.id,
    app: row.client.name,
    company: row.company.name,
    scopes: row.scopes,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  }));
}
