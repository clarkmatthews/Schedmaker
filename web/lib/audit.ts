import { prisma } from "@/lib/db";

export type AuditEntry = {
  companyId?: string | null;
  actorId: string | null;
  action: string;
  targetUserId?: string | null;
  summary?: string;
};

/**
 * Records a sensitive change (roles, passwords, access, settings). Never
 * throws: a failed audit write is logged but doesn't undo the change.
 */
export async function recordAudit(entry: AuditEntry) {
  try {
    await prisma.auditLog.create({
      data: {
        companyId: entry.companyId ?? null,
        actorId: entry.actorId,
        action: entry.action,
        targetUserId: entry.targetUserId ?? null,
        summary: (entry.summary ?? "").slice(0, 500),
      },
    });
  } catch (error) {
    console.error("[audit] could not record", entry.action, error);
  }
}
