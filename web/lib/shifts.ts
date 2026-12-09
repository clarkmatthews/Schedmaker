import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  notifyChangedShift,
  notifyNewShifts,
  notifyRemovedShifts,
} from "@/lib/notifications";
import { weekRange } from "@/lib/scheduling/range";

export { weekRange };

export const MAX_SHIFT_MS = 23 * 60 * 60 * 1000;

export type ShiftLike = {
  userId: string | null;
  published: boolean;
  start: Date;
  stop: Date;
};

export function validateShiftTimes(start: Date, stop: Date) {
  const duration = stop.getTime() - start.getTime();
  if (duration <= 0) {
    throw new Error("Stop must be after start.");
  }
  if (duration > MAX_SHIFT_MS) {
    throw new Error("Shifts exceed the maximum 23 hour duration.");
  }
}

export function overlapShiftError(companyName: string | null, sameCompany: boolean) {
  if (!sameCompany && companyName) {
    return `This employee already has a shift at ${companyName} during that time.`;
  }
  return "This employee already has a shift during that time.";
}

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Makes other transactions that book these people wait until this one ends,
 * so two managers can't give one person overlapping shifts at the same moment.
 * Held until the transaction commits or rolls back. Ids are sorted so two
 * transactions locking the same people can't deadlock.
 */
export async function lockPeopleSchedules(tx: Prisma.TransactionClient, userIds: (string | null | undefined)[]) {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))].sort();
  for (const id of ids) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"shift-user:" + id}, 0))`;
  }
}

/**
 * Overlapping shifts start before `stop` and no earlier than one maximum shift
 * length before `start`, so both ends of the [userId, start] index are used.
 */
export function overlapWhere(userId: string, start: Date, stop: Date) {
  return {
    userId,
    start: { lt: stop, gt: new Date(start.getTime() - MAX_SHIFT_MS) },
    stop: { gt: start },
  };
}

/**
 * Pass `db` (a transaction) to check inside it; the person is then locked
 * until that transaction ends.
 */
export async function assertNoUserOverlap(params: {
  userId: string | null;
  start: Date;
  stop: Date;
  excludeShiftId?: string;
  companyId?: string;
  db?: Prisma.TransactionClient;
}) {
  if (!params.userId) return;
  const db: Db = params.db ?? prisma;
  if (params.db) await lockPeopleSchedules(params.db, [params.userId]);
  const conflict = await db.shift.findFirst({
    where: {
      ...overlapWhere(params.userId, params.start, params.stop),
      ...(params.excludeShiftId ? { id: { not: params.excludeShiftId } } : {}),
    },
    select: {
      team: { select: { companyId: true, company: { select: { name: true } } } },
    },
  });
  if (conflict) {
    throw new Error(
      overlapShiftError(
        conflict.team.company.name,
        params.companyId != null && conflict.team.companyId === params.companyId,
      ),
    );
  }
}

export async function notifyShiftCreated(shift: ShiftLike) {
  if (shift.userId && shift.published && shift.start > new Date()) {
    await notifyNewShifts(shift.userId, [shift]);
  }
}

export async function notifyShiftDeleted(shift: ShiftLike) {
  if (shift.userId && shift.published && shift.start > new Date()) {
    await notifyRemovedShifts(shift.userId, [shift]);
  }
}

export async function notifyShiftUpdated(
  orig: ShiftLike,
  next: ShiftLike,
  suppressNotification = false,
) {
  if (suppressNotification) return;
  const now = new Date();

  if (!orig.published && next.published) {
    if (next.start > now && next.userId) {
      await notifyNewShifts(next.userId, [next]);
    }
    return;
  }

  if (orig.published && !next.published) {
    if (orig.start > now && orig.userId) {
      await notifyRemovedShifts(orig.userId, [orig]);
    }
    return;
  }

  if (!orig.published && !next.published) {
    return;
  }

  if (orig.userId === next.userId) {
    if (orig.userId && next.start > now) {
      await notifyChangedShift(orig.userId, orig, next);
    }
    return;
  }

  if (orig.userId && orig.start > now) {
    await notifyRemovedShifts(orig.userId, [orig]);
  }
  if (next.userId && next.start > now) {
    await notifyNewShifts(next.userId, [next]);
  }
}
