import { revalidatePath } from "next/cache";
import { formatInTimeZone } from "date-fns-tz";
import { prisma } from "@/lib/db";
import { ActionError, can, getCompanyAccess } from "@/lib/permissions";
import { recordAudit } from "@/lib/audit";
import { addDateKey, zonedDayStart, zonedTodayKey } from "@/lib/scheduling/zoned";
import { isDateKey, revalidateAvailabilityFor } from "@/lib/services/availability";
import {
  notifyTimeOffDecided,
  notifyTimeOffRequested,
} from "@/lib/notifications/time-off";

// Time-off requests: a person asks for dates off in one company, and someone
// whose role has Availability Edit approves or denies. Approving creates one
// dated unavailable entry per day, linked to the request, so the schedule's
// red bars and warnings work as usual. Cancelling removes those entries.
// Shared by the Availability page and AI agents.

export const MAX_TIME_OFF_DAYS = 31;

export type TimeOffInput = {
  from: string;
  to: string;
  allDay: boolean;
  startMinutes?: number | null;
  endMinutes?: number | null;
  note?: string;
};

export type TimeOffStatus = "pending" | "approved" | "denied" | "cancelled";

export type TimeOffView = {
  id: string;
  userId: string;
  person: string;
  from: string;
  to: string;
  allDay: boolean;
  startMinutes: number | null;
  endMinutes: number | null;
  note: string;
  status: TimeOffStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string;
  createdAt: string;
  /** Published shifts the person already has on those days, in this company. */
  conflicts: { shiftId: string; date: string; start: string; end: string; job: string | null }[];
};

const dateKeyOf = (value: Date) => value.toISOString().slice(0, 10);
const dateOf = (key: string) => new Date(`${key}T00:00:00.000Z`);

async function loadCompany(companyId: string) {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { id: true, name: true, archived: true, availabilityEnabled: true, defaultTimezone: true },
  });
  if (!company || company.archived) throw new ActionError("Company not found.");
  if (!company.availabilityEnabled) throw new ActionError("Availability is turned off for this company.");
  return company;
}

/** Directory members (not deactivated) and people on an active loan here. */
async function isMember(userId: string, companyId: string) {
  const [directory, loan] = await Promise.all([
    prisma.directory.findUnique({
      where: { companyId_userId: { companyId, userId } },
      select: { deactivated: true },
    }),
    prisma.employeeLoan.findUnique({
      where: { userId_companyId: { userId, companyId } },
      select: { active: true },
    }),
  ]);
  return Boolean((directory && !directory.deactivated) || loan?.active);
}

export async function canApproveTimeOff(actorId: string, companyId: string) {
  return can(await getCompanyAccess(actorId, companyId), "availability", "edit");
}

function validMinutes(value: number | null | undefined, allowMidnightEnd: boolean) {
  if (value == null || !Number.isInteger(value) || value % 15 !== 0) return null;
  const max = allowMidnightEnd ? 24 * 60 : 24 * 60 - 15;
  return value < 0 || value > max ? null : value;
}

function revalidateTimeOff(companyId: string) {
  revalidatePath(`/app/companies/${companyId}`, "layout");
}

/** Creates a request. People who can approve time off get theirs approved straight away. */
export async function requestTimeOff(actorId: string, companyId: string, input: TimeOffInput) {
  const company = await loadCompany(companyId);
  if (!(await isMember(actorId, companyId))) throw new ActionError("You don't work at this company.");

  const { from, to } = input;
  if (!isDateKey(from) || !isDateKey(to)) throw new ActionError("Dates must look like 2026-12-31.");
  if (to < from) throw new ActionError("The last day is before the first day.");
  if (to > addDateKey(from, MAX_TIME_OFF_DAYS - 1)) {
    throw new ActionError(`Ask for at most ${MAX_TIME_OFF_DAYS} days at a time.`);
  }
  if (from < zonedTodayKey(company.defaultTimezone)) {
    throw new ActionError("Time off has to start today or later.");
  }
  let startMinutes: number | null = null;
  let endMinutes: number | null = null;
  if (!input.allDay) {
    startMinutes = validMinutes(input.startMinutes, false);
    endMinutes = validMinutes(input.endMinutes, true);
    if (startMinutes == null || endMinutes == null || startMinutes >= endMinutes) {
      throw new ActionError("Choose a start time and a later end time, in 15-minute steps.");
    }
  }
  const note = (input.note ?? "").trim().slice(0, 500);

  const overlapping = await prisma.timeOffRequest.findFirst({
    where: {
      companyId,
      userId: actorId,
      status: { in: ["pending", "approved"] },
      startDate: { lte: dateOf(to) },
      endDate: { gte: dateOf(from) },
    },
    select: { id: true },
  });
  if (overlapping) throw new ActionError("You already asked for time off on some of these days.");

  const request = await prisma.timeOffRequest.create({
    data: {
      companyId,
      userId: actorId,
      startDate: dateOf(from),
      endDate: dateOf(to),
      allDay: input.allDay,
      startMinutes,
      endMinutes,
      note,
    },
  });

  if (await canApproveTimeOff(actorId, companyId)) {
    await approveTimeOff(actorId, request.id, { notify: false });
    return { id: request.id, status: "approved" as const };
  }
  revalidateTimeOff(companyId);
  await notifyTimeOffRequested(request.id);
  return { id: request.id, status: "pending" as const };
}

async function loadRequest(requestId: string) {
  const request = await prisma.timeOffRequest.findUnique({ where: { id: requestId } });
  if (!request) throw new ActionError("That request is no longer there.");
  return request;
}

export async function approveTimeOff(
  actorId: string,
  requestId: string,
  options: { notify?: boolean } = {},
) {
  const request = await loadRequest(requestId);
  if (!(await canApproveTimeOff(actorId, request.companyId))) {
    throw new ActionError("Your role can't approve time off.");
  }
  if (request.status !== "pending") throw new ActionError("That request was already decided.");

  const from = dateKeyOf(request.startDate);
  const to = dateKeyOf(request.endDate);
  const days: string[] = [];
  for (let key = from; key <= to; key = addDateKey(key, 1)) days.push(key);

  const claimed = await prisma.$transaction(async (tx) => {
    const updated = await tx.timeOffRequest.updateMany({
      where: { id: request.id, status: "pending" },
      data: { status: "approved", decidedById: actorId, decidedAt: new Date() },
    });
    if (updated.count === 0) return false;
    await tx.unavailability.createMany({
      data: days.map((key) => ({
        userId: request.userId,
        kind: "date",
        date: dateOf(key),
        allDay: request.allDay,
        startMinutes: request.startMinutes,
        endMinutes: request.endMinutes,
        timeOffRequestId: request.id,
      })),
    });
    return true;
  });
  if (!claimed) throw new ActionError("That request was already decided.");

  await recordAudit({
    companyId: request.companyId,
    actorId,
    targetUserId: request.userId,
    action: "time_off.approved",
    summary: from === to ? from : `${from} to ${to}`,
  });
  await revalidateAvailabilityFor(request.userId);
  revalidateTimeOff(request.companyId);
  if (options.notify !== false && actorId !== request.userId) await notifyTimeOffDecided(request.id);
  return { id: request.id, status: "approved" as const };
}

export async function denyTimeOff(actorId: string, requestId: string, note = "") {
  const request = await loadRequest(requestId);
  if (!(await canApproveTimeOff(actorId, request.companyId))) {
    throw new ActionError("Your role can't deny time off.");
  }
  const updated = await prisma.timeOffRequest.updateMany({
    where: { id: request.id, status: "pending" },
    data: {
      status: "denied",
      decidedById: actorId,
      decidedAt: new Date(),
      decisionNote: note.trim().slice(0, 500),
    },
  });
  if (updated.count === 0) throw new ActionError("That request was already decided.");
  await recordAudit({
    companyId: request.companyId,
    actorId,
    targetUserId: request.userId,
    action: "time_off.denied",
    summary: `${dateKeyOf(request.startDate)} to ${dateKeyOf(request.endDate)}`,
  });
  revalidateTimeOff(request.companyId);
  await notifyTimeOffDecided(request.id);
  return { id: request.id, status: "denied" as const };
}

/** The requester, or an approver, takes back a pending or approved request. */
export async function cancelTimeOff(actorId: string, requestId: string) {
  const request = await loadRequest(requestId);
  const own = request.userId === actorId;
  if (!own && !(await canApproveTimeOff(actorId, request.companyId))) {
    throw new ActionError("You can only cancel your own requests.");
  }
  if (request.status !== "pending" && request.status !== "approved") {
    throw new ActionError("That request is already closed.");
  }
  await prisma.$transaction([
    prisma.timeOffRequest.update({
      where: { id: request.id },
      data: { status: "cancelled", decidedById: actorId, decidedAt: new Date() },
    }),
    prisma.unavailability.deleteMany({ where: { timeOffRequestId: request.id } }),
  ]);
  if (request.status === "approved") {
    await recordAudit({
      companyId: request.companyId,
      actorId,
      targetUserId: request.userId,
      action: "time_off.cancelled",
      summary: `${dateKeyOf(request.startDate)} to ${dateKeyOf(request.endDate)}`,
    });
  }
  await revalidateAvailabilityFor(request.userId);
  revalidateTimeOff(request.companyId);
  if (!own) await notifyTimeOffDecided(request.id);
  return { id: request.id, status: "cancelled" as const };
}

async function toViews(
  rows: Awaited<ReturnType<typeof loadRows>>,
  timezone: string,
  companyId: string,
): Promise<TimeOffView[]> {
  if (rows.length === 0) return [];
  const open = rows.filter((row) => row.status === "pending" || row.status === "approved");
  const shifts = open.length
    ? await prisma.shift.findMany({
        where: {
          published: true,
          team: { companyId },
          OR: open.map((row) => ({
            userId: row.userId,
            start: { lt: zonedDayStart(addDateKey(dateKeyOf(row.endDate), 1), timezone) },
            stop: { gt: zonedDayStart(dateKeyOf(row.startDate), timezone) },
          })),
        },
        select: { id: true, userId: true, start: true, stop: true, job: { select: { name: true } } },
        orderBy: { start: "asc" },
      })
    : [];
  return rows.map((row) => {
    const from = dateKeyOf(row.startDate);
    const to = dateKeyOf(row.endDate);
    const conflicts =
      row.status === "pending" || row.status === "approved"
        ? shifts
            .filter((shift) => {
              const day = formatInTimeZone(shift.start, timezone, "yyyy-MM-dd");
              if (shift.userId !== row.userId || day < from || day > to) return false;
              if (row.allDay) return true;
              const startMin =
                Number(formatInTimeZone(shift.start, timezone, "H")) * 60 +
                Number(formatInTimeZone(shift.start, timezone, "m"));
              const length = (shift.stop.getTime() - shift.start.getTime()) / 60_000;
              return startMin < row.endMinutes! && startMin + length > row.startMinutes!;
            })
            .map((shift) => ({
              shiftId: shift.id,
              date: formatInTimeZone(shift.start, timezone, "yyyy-MM-dd"),
              start: formatInTimeZone(shift.start, timezone, "h:mm a"),
              end: formatInTimeZone(shift.stop, timezone, "h:mm a"),
              job: shift.job?.name ?? null,
            }))
        : [];
    return {
      id: row.id,
      userId: row.userId,
      person: row.user.name || row.user.email,
      from,
      to,
      allDay: row.allDay,
      startMinutes: row.startMinutes,
      endMinutes: row.endMinutes,
      note: row.note,
      status: row.status as TimeOffStatus,
      decidedBy: row.decidedBy ? row.decidedBy.name || row.decidedBy.email : null,
      decidedAt: row.decidedAt?.toISOString() ?? null,
      decisionNote: row.decisionNote,
      createdAt: row.createdAt.toISOString(),
      conflicts,
    };
  });
}

function loadRows(where: Parameters<typeof prisma.timeOffRequest.findMany>[0]) {
  return prisma.timeOffRequest
    .findMany({
      ...where,
      include: { user: { select: { name: true, email: true } } },
    })
    .then(async (rows) => {
      const deciderIds = [...new Set(rows.flatMap((row) => (row.decidedById ? [row.decidedById] : [])))];
      const deciders = deciderIds.length
        ? await prisma.user.findMany({ where: { id: { in: deciderIds } }, select: { id: true, name: true, email: true } })
        : [];
      return rows.map((row) => ({
        ...row,
        decidedBy: deciders.find((user) => user.id === row.decidedById) ?? null,
      }));
    });
}

/** What the Availability page shows: your requests, and for approvers the queue. */
export async function timeOffBoard(actorId: string, companyId: string) {
  const company = await loadCompany(companyId);
  const approver = await canApproveTimeOff(actorId, companyId);
  const today = dateOf(zonedTodayKey(company.defaultTimezone));
  const recent = new Date(today.getTime() - 60 * 86_400_000);
  const [mine, pending, upcoming] = await Promise.all([
    loadRows({
      where: { companyId, userId: actorId, endDate: { gte: recent } },
      orderBy: { startDate: "desc" },
      take: 50,
    }),
    approver
      ? loadRows({ where: { companyId, status: "pending" }, orderBy: { startDate: "asc" }, take: 100 })
      : Promise.resolve([]),
    approver
      ? loadRows({
          where: { companyId, status: "approved", endDate: { gte: today } },
          orderBy: { startDate: "asc" },
          take: 100,
        })
      : Promise.resolve([]),
  ]);
  const tz = company.defaultTimezone;
  return {
    canApprove: approver,
    mine: await toViews(mine, tz, companyId),
    pending: await toViews(pending, tz, companyId),
    upcoming: await toViews(upcoming, tz, companyId),
  };
}

export async function pendingTimeOffCount(companyId: string) {
  return prisma.timeOffRequest.count({ where: { companyId, status: "pending" } });
}
