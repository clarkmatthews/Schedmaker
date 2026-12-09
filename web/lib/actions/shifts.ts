"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { prisma } from "@/lib/db";
import { userFacingMessage } from "@/lib/user-error";
import { ActionError, assertTeamInCompany, requirePermission } from "@/lib/permissions";
import {
  notifyShiftCreated,
  notifyShiftDeleted,
  notifyShiftUpdated,
  validateShiftTimes,
  assertNoUserOverlap,
  lockPeopleSchedules,
  MAX_SHIFT_MS,
  overlapShiftError,
} from "@/lib/shifts";
import { notifyNewShifts, notifyRemovedShifts } from "@/lib/notifications";
import { notifyPublishedSchedule } from "@/lib/notifications/schedule-mms";
import { pushToUsers } from "@/lib/push";
import {
  durationSlots,
  END_SLOT,
  MAX_BREAK_SLOTS,
  SLOT_MINUTES,
  SLOTS_PER_DAY,
} from "@/lib/scheduling/time-grid";
import {
  addDateKey,
  zonedDayKey,
  zonedDayStart,
  zonedShiftSlots,
  zonedSlotInstant,
  zonedSnapToSlot,
} from "@/lib/scheduling/zoned";
import { assertBreaksDoNotOverlap } from "@/lib/scheduling/break-rules";
import {
  assertScheduleDayEditable,
  getScheduleLock,
  isLockedScheduleDay,
  shiftDayKey,
} from "@/lib/scheduling/schedule-lock";
import { assertShiftWithinHours, toHoursTemplateView } from "@/lib/scheduling/hours";

function emptyId(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  return text || null;
}

export type BreakInput = {
  offsetMinutes: number;
  durationMinutes: number;
};

function parseDays(formData: FormData) {
  const raw = String(formData.get("days") ?? "[]");
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((value) => String(value))
      .filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value));
  } catch {
    return [];
  }
}

function parseBreaks(formData: FormData): BreakInput[] {
  const raw = String(formData.get("breaks") ?? "");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => {
      const row = item as BreakInput;
      return {
        offsetMinutes: Number(row.offsetMinutes),
        durationMinutes: Number(row.durationMinutes),
      };
    });
  } catch {
    throw new Error("Invalid break data.");
  }
}

function parseResponsibilityIds(formData: FormData): string[] {
  const raw = String(formData.get("responsibilityIds") ?? "");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.map((value) => String(value).trim()).filter(Boolean))];
  } catch {
    throw new Error("Invalid responsibility data.");
  }
}

async function assertResponsibilities(
  companyId: string,
  ids: string[],
  alreadyAssigned: string[] = [],
) {
  if (!ids.length) return;
  const unique = [...new Set(ids)];
  const allowedArchived = new Set(alreadyAssigned);
  const rows = await prisma.responsibility.findMany({
    where: { id: { in: unique }, companyId },
  });
  if (rows.length !== unique.length) {
    throw new Error("Invalid responsibility.");
  }
  for (const row of rows) {
    if (row.archived && !allowedArchived.has(row.id)) {
      throw new Error("That responsibility is archived.");
    }
  }
}

/** Runs after the response has gone out; failures are logged, never shown. */
function inBackground(label: string, work: () => Promise<unknown>) {
  after(async () => {
    try {
      await work();
    } catch (error) {
      console.error(`[shifts] ${label} failed`, error);
    }
  });
}

async function eachInBatches<T>(items: T[], size: number, fn: (item: T) => Promise<unknown>) {
  for (let index = 0; index < items.length; index += size) {
    await Promise.all(
      items.slice(index, index + size).map(async (item) => {
        try {
          await fn(item);
        } catch (error) {
          console.error("[shifts] notice failed", error);
        }
      }),
    );
  }
}

function responsibilityCreates(ids: string[]) {
  return ids.map((responsibilityId) => ({ responsibilityId }));
}

/** Shift instants from a company-zone day key and 15-minute slots. */
function datesFromSlots(dayKey: string, startIndex: number, stopIndex: number, timezone: string) {
  const startSlot = Math.min(Math.max(Math.round(startIndex), 0), SLOTS_PER_DAY - 1);
  const start = zonedSlotInstant(dayKey, startSlot, timezone);
  if (stopIndex >= END_SLOT) {
    // Midnight or later: the stop is on the next day.
    return { start, stop: zonedSlotInstant(dayKey, Math.round(stopIndex), timezone) };
  }
  const stopSlot = Math.max(Math.round(stopIndex), 0);
  let stop = zonedSlotInstant(dayKey, stopSlot, timezone);
  if (stop <= start) {
    stop = zonedSlotInstant(dayKey, stopSlot + SLOTS_PER_DAY, timezone);
  }
  return { start, stop };
}

async function loadHoursContext(companyId: string, teamId: string) {
  const team = await prisma.team.findFirst({
    where: { id: teamId, companyId },
    select: {
      company: {
        select: {
          defaultTimezone: true,
          hoursTemplate: { include: { days: true } },
        },
      },
    },
  });
  if (!team) {
    throw new ActionError("Team not found.");
  }
  return {
    timezone: team.company.defaultTimezone || "UTC",
    template: team.company.hoursTemplate
      ? toHoursTemplateView(team.company.hoursTemplate)
      : null,
  };
}

function parseSlotTimes(
  formData: FormData,
  timezone: string,
  fallbackStart?: Date,
  fallbackStop?: Date,
) {
  const dayRaw = String(formData.get("day") ?? "");
  const startSlotRaw = formData.get("startSlot");
  const stopSlotRaw = formData.get("stopSlot");
  if (startSlotRaw != null && stopSlotRaw != null && dayRaw) {
    return datesFromSlots(dayRaw, Number(startSlotRaw), Number(stopSlotRaw), timezone);
  }

  const startValue = formData.get("start");
  const stopValue = formData.get("stop");
  const start = zonedSnapToSlot(
    startValue ? new Date(String(startValue)) : fallbackStart ?? new Date(),
    timezone,
  );
  const stop = zonedSnapToSlot(
    stopValue ? new Date(String(stopValue)) : fallbackStop ?? new Date(),
    timezone,
  );
  return { start, stop };
}

function normalizeBreaks(start: Date, stop: Date, raw: BreakInput[]) {
  const shiftMinutes = durationSlots(start, stop) * SLOT_MINUTES;
  const normalized = raw.map((item) => {
    const offset = Math.round(item.offsetMinutes / SLOT_MINUTES) * SLOT_MINUTES;
    const duration = Math.round(item.durationMinutes / SLOT_MINUTES) * SLOT_MINUTES;
    if (duration < SLOT_MINUTES) {
      throw new Error("Breaks must be at least 15 minutes.");
    }
    if (duration > MAX_BREAK_SLOTS * SLOT_MINUTES) {
      throw new Error("Breaks cannot exceed 4 hours.");
    }
    if (offset < 0 || offset + duration > shiftMinutes) {
      throw new Error("Breaks must sit inside the shift.");
    }
    return {
      start: new Date(start.getTime() + offset * 60 * 1000),
      stop: new Date(start.getTime() + (offset + duration) * 60 * 1000),
    };
  });
  assertBreaksDoNotOverlap(normalized);
  return normalized;
}

function offsetBreaks<T extends { start: Date; stop: Date }>(
  breaks: T[],
  deltaMs: number,
) {
  const next = breaks.map((item) => ({
    start: new Date(item.start.getTime() + deltaMs),
    stop: new Date(item.stop.getTime() + deltaMs),
  }));
  assertBreaksDoNotOverlap(next);
  return next;
}

async function assertAssignableUser(companyId: string, userId: string) {
  const directory = await prisma.directory.findUnique({
    where: { companyId_userId: { companyId, userId } },
  });
  if (directory) {
    if (directory.deactivated) throw new Error("This employee is deactivated.");
    return;
  }
  const [loan, user] = await Promise.all([
    prisma.employeeLoan.findUnique({
      where: { userId_companyId: { userId, companyId } },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { homeCompanyId: true },
    }),
  ]);
  if (!loan?.active) throw new Error("Worker is not in this company.");
  if (user?.homeCompanyId) {
    const home = await prisma.directory.findUnique({
      where: { companyId_userId: { companyId: user.homeCompanyId, userId } },
      select: { deactivated: true },
    });
    if (home?.deactivated) throw new Error("This employee is deactivated.");
  }
}

async function assertEmployeeJob(
  companyId: string,
  teamId: string,
  jobId: string | null,
  userId: string,
) {
  const [assignments, directory] = await Promise.all([
    prisma.employeeJob.findMany({
      where: { userId, job: { archived: false } },
      select: { jobId: true, job: { select: { teamId: true } } },
    }),
    prisma.directory.findUnique({
      where: { companyId_userId: { companyId, userId } },
      select: { userId: true },
    }),
  ]);
  const allowed = directory
    ? assignments.filter((assignment) => assignment.job.teamId === teamId)
    : assignments;
  if (allowed.length === 0) {
    throw new Error("Assign this employee a job before scheduling them.");
  }
  if (!jobId) throw new Error("Choose a job for this employee.");
  if (!allowed.some((assignment) => assignment.jobId === jobId)) {
    throw new Error("That job is not assigned to this employee.");
  }
}

async function assertJobAndUser(
  companyId: string,
  teamId: string,
  jobId: string | null,
  userId: string | null,
  keepUserId?: string | null,
) {
  if (!userId) {
    if (jobId) {
      const job = await prisma.job.findFirst({
        where: { id: jobId, teamId, archived: false },
        select: { id: true },
      });
      if (!job) throw new Error("Invalid job.");
    }
    return;
  }
  if (keepUserId && userId === keepUserId) {
    const directory = await prisma.directory.findUnique({
      where: { companyId_userId: { companyId, userId } },
      select: { deactivated: true },
    });
    if (directory?.deactivated) throw new Error("This employee is deactivated.");
    if (!directory) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { homeCompanyId: true },
      });
      if (user?.homeCompanyId) {
        const home = await prisma.directory.findUnique({
          where: { companyId_userId: { companyId: user.homeCompanyId, userId } },
          select: { deactivated: true },
        });
        if (home?.deactivated) throw new Error("This employee is deactivated.");
      }
    }
    await assertEmployeeJob(companyId, teamId, jobId, userId);
    return;
  }
  await assertAssignableUser(companyId, userId);
  await assertEmployeeJob(companyId, teamId, jobId, userId);
}

function revalidateScheduling(companyId: string, teamId: string) {
  revalidatePath(`/app/companies/${companyId}/teams/${teamId}/scheduling`);
}

export async function createShiftAction(
  companyId: string,
  teamId: string,
  formData: FormData,
) {
  return createShiftsAction(companyId, teamId, formData);
}

export async function createShiftsAction(
  companyId: string,
  teamId: string,
  formData: FormData,
) {
  try {
    await requirePermission(companyId, "schedule", "edit");
    await assertTeamInCompany(companyId, teamId);
    const { timezone, template } = await loadHoursContext(companyId, teamId);
    const days = parseDays(formData);
    const fallbackDay = String(formData.get("day") ?? "");
    const targets = days.length ? days : fallbackDay ? [fallbackDay] : [];
    let startSlot = Number(formData.get("startSlot") ?? 36);
    let stopSlot = Number(formData.get("stopSlot") ?? 68);
    if (!targets.length) {
      const { start, stop } = parseSlotTimes(formData, timezone);
      const slots = zonedShiftSlots(start, stop, timezone);
      targets.push(slots.dayKey);
      startSlot = slots.startSlot;
      stopSlot = slots.stopSlot;
    }

    const jobId = emptyId(formData.get("jobId"));
    const userId = emptyId(formData.get("userId"));
    const published = String(formData.get("published") ?? "") === "true";
    const breakInputs = parseBreaks(formData);
    const responsibilityIds = parseResponsibilityIds(formData);

    await assertJobAndUser(companyId, teamId, jobId, userId);
    await assertResponsibilities(companyId, responsibilityIds);
    const plannedStarts = targets.map(
      (day) => datesFromSlots(day, startSlot, stopSlot, timezone).start,
    );
    await assertScheduleDayEditable(companyId, teamId, plannedStarts);

    const created = await prisma.$transaction(async (tx) => {
      const shifts = [];
      for (const day of targets) {
        const { start, stop } = datesFromSlots(day, startSlot, stopSlot, timezone);
        validateShiftTimes(start, stop);
        assertShiftWithinHours(template, start, stop, timezone);
        await assertNoUserOverlap({ userId, start, stop, companyId, db: tx });
        const breaks = normalizeBreaks(start, stop, breakInputs);
        const shift = await tx.shift.create({
          data: {
            teamId,
            jobId,
            userId,
            start,
            stop,
            published,
            breaks: { create: breaks },
            responsibilities: { create: responsibilityCreates(responsibilityIds) },
          },
        });
        shifts.push(shift);
      }
      return shifts;
    });

    for (const shift of created) {
      await notifyShiftCreated(shift);
    }
    revalidateScheduling(companyId, teamId);
    return { ok: true as const, count: created.length };
  } catch (error) {
    const shown = userFacingMessage(error);
    if (shown) return { error: shown };
    return { error: "Could not create shift." };
  }
}

export async function updateShiftAction(
  companyId: string,
  teamId: string,
  shiftId: string,
  formData: FormData,
) {
  try {
    await requirePermission(companyId, "schedule", "edit");
    await assertTeamInCompany(companyId, teamId);
    const orig = await prisma.shift.findFirst({
      where: { id: shiftId, teamId },
      include: { breaks: true, responsibilities: true },
    });
    if (!orig) return { error: "Shift not found." };

    const { timezone, template } = await loadHoursContext(companyId, teamId);
    const { start, stop } = parseSlotTimes(formData, timezone, orig.start, orig.stop);
    const jobId = emptyId(formData.get("jobId"));
    const userId = emptyId(formData.get("userId"));
    const published = String(formData.get("published") ?? "") === "true";
    validateShiftTimes(start, stop);
    assertShiftWithinHours(template, start, stop, timezone);
    await assertJobAndUser(companyId, teamId, jobId, userId, orig.userId);
    await assertNoUserOverlap({ userId, start, stop, excludeShiftId: shiftId, companyId });
    await assertScheduleDayEditable(companyId, teamId, [orig.start, start]);

    const hasBreaksField = formData.has("breaks");
    const nextBreaks = hasBreaksField
      ? normalizeBreaks(start, stop, parseBreaks(formData))
      : offsetBreaks(orig.breaks, start.getTime() - orig.start.getTime());
    const assignedIds = orig.responsibilities.map((row) => row.responsibilityId);
    const nextResponsibilityIds = formData.has("responsibilityIds")
      ? parseResponsibilityIds(formData)
      : assignedIds;
    await assertResponsibilities(companyId, nextResponsibilityIds, assignedIds);

    const next = await prisma.$transaction(async (tx) => {
      await assertNoUserOverlap({ userId, start, stop, excludeShiftId: shiftId, companyId, db: tx });
      await tx.shiftBreak.deleteMany({ where: { shiftId } });
      await tx.shiftResponsibility.deleteMany({ where: { shiftId } });
      return tx.shift.update({
        where: { id: shiftId },
        data: {
          start,
          stop,
          jobId,
          userId,
          published,
          // An edited draft is the manager's now: Generate week keeps it.
          generatedRunId: null,
          breaks: { create: nextBreaks },
          responsibilities: { create: responsibilityCreates(nextResponsibilityIds) },
        },
      });
    });

    await notifyShiftUpdated(orig, next);
    revalidateScheduling(companyId, teamId);
    return { ok: true as const };
  } catch (error) {
    const shown = userFacingMessage(error);
    if (shown) return { error: shown };
    return { error: "Could not update shift." };
  }
}

export async function placeShiftAction(
  companyId: string,
  teamId: string,
  shiftId: string,
  formData: FormData,
) {
  try {
    await requirePermission(companyId, "schedule", "edit");
    await assertTeamInCompany(companyId, teamId);
    const orig = await prisma.shift.findFirst({
      where: { id: shiftId, teamId },
      include: { breaks: true, responsibilities: true },
    });
    if (!orig) return { error: "Shift not found." };

    const copy = String(formData.get("copy") ?? "") === "true";
    const { timezone, template } = await loadHoursContext(companyId, teamId);
    const { start, stop } = parseSlotTimes(formData, timezone, orig.start, orig.stop);
    const jobId = emptyId(formData.get("jobId"));
    const userId = emptyId(formData.get("userId"));
    validateShiftTimes(start, stop);
    assertShiftWithinHours(template, start, stop, timezone);
    await assertJobAndUser(companyId, teamId, jobId, userId, copy ? null : orig.userId);
    await assertNoUserOverlap({
      userId,
      start,
      stop,
      excludeShiftId: copy ? undefined : shiftId,
      companyId,
    });
    await assertScheduleDayEditable(
      companyId,
      teamId,
      copy ? [start] : [orig.start, start],
    );

    const breaks = offsetBreaks(orig.breaks, start.getTime() - orig.start.getTime());

    const origResponsibilityIds = orig.responsibilities.map((row) => row.responsibilityId);

    if (copy) {
      const created = await prisma.$transaction(async (tx) => {
        await assertNoUserOverlap({ userId, start, stop, companyId, db: tx });
        return tx.shift.create({
        data: {
          teamId,
          jobId,
          userId,
          start,
          stop,
          published: orig.published,
          breaks: { create: breaks.map(({ start: bStart, stop: bStop }) => ({ start: bStart, stop: bStop })) },
          responsibilities: { create: responsibilityCreates(origResponsibilityIds) },
        },
        });
      });
      await notifyShiftCreated(created);
    } else {
      const next = await prisma.$transaction(async (tx) => {
        await assertNoUserOverlap({ userId, start, stop, excludeShiftId: shiftId, companyId, db: tx });
        await tx.shiftBreak.deleteMany({ where: { shiftId } });
        return tx.shift.update({
          where: { id: shiftId },
          data: {
            start,
            stop,
            jobId,
            userId,
            generatedRunId: null,
            breaks: { create: breaks.map(({ start: bStart, stop: bStop }) => ({ start: bStart, stop: bStop })) },
          },
        });
      });
      await notifyShiftUpdated(orig, next);
    }

    revalidateScheduling(companyId, teamId);
    return { ok: true as const };
  } catch (error) {
    const shown = userFacingMessage(error);
    if (shown) return { error: shown };
    return { error: "Could not place shift." };
  }
}

export async function copyShiftAction(
  companyId: string,
  teamId: string,
  shiftId: string,
  formData: FormData,
) {
  try {
    await requirePermission(companyId, "schedule", "edit");
    await assertTeamInCompany(companyId, teamId);
    const orig = await prisma.shift.findFirst({
      where: { id: shiftId, teamId },
      include: { breaks: true, responsibilities: true },
    });
    if (!orig) return { error: "Shift not found." };

    const { timezone, template } = await loadHoursContext(companyId, teamId);
    const { dayKey: origDay, startSlot, stopSlot } = zonedShiftSlots(
      orig.start,
      orig.stop,
      timezone,
    );
    const days = parseDays(formData).filter((day) => day !== origDay);
    if (!days.length) return { error: "Select at least one other day to copy." };

    const relativeBreaks = orig.breaks.map((item) => ({
      offsetMinutes: Math.round((item.start.getTime() - orig.start.getTime()) / 60000),
      durationMinutes: Math.round((item.stop.getTime() - item.start.getTime()) / 60000),
    }));

    const plannedStarts = days.map(
      (day) => datesFromSlots(day, startSlot, stopSlot, timezone).start,
    );
    await assertScheduleDayEditable(companyId, teamId, plannedStarts);

    const created = await prisma.$transaction(async (tx) => {
      const shifts = [];
      for (const day of days) {
        const { start, stop } = datesFromSlots(day, startSlot, stopSlot, timezone);
        validateShiftTimes(start, stop);
        assertShiftWithinHours(template, start, stop, timezone);
        await assertNoUserOverlap({ userId: orig.userId, start, stop, companyId, db: tx });
        const breaks = normalizeBreaks(start, stop, relativeBreaks);
        shifts.push(
          await tx.shift.create({
            data: {
              teamId,
              jobId: orig.jobId,
              userId: orig.userId,
              start,
              stop,
              published: orig.published,
              breaks: { create: breaks },
              responsibilities: {
                create: responsibilityCreates(
                  orig.responsibilities.map((row) => row.responsibilityId),
                ),
              },
            },
          }),
        );
      }
      return shifts;
    });

    for (const shift of created) {
      await notifyShiftCreated(shift);
    }
    revalidateScheduling(companyId, teamId);
    return { ok: true as const, count: created.length };
  } catch (error) {
    const shown = userFacingMessage(error);
    if (shown) return { error: shown };
    return { error: "Could not copy shift." };
  }
}

export async function copyLastPeriodAction(
  companyId: string,
  teamId: string,
  rangeStartIso: string,
  rangeEndIso: string,
) {
  try {
    await requirePermission(companyId, "schedule", "edit");
    await assertTeamInCompany(companyId, teamId);

    const targetStart = new Date(rangeStartIso);
    const targetEnd = new Date(rangeEndIso);
    if (
      Number.isNaN(targetStart.getTime()) ||
      Number.isNaN(targetEnd.getTime()) ||
      targetEnd.getTime() <= targetStart.getTime()
    ) {
      return { error: "Invalid date range." };
    }

    const { timezone, template } = await loadHoursContext(companyId, teamId);
    // Step back one calendar week in the company zone, so a DST change between
    // the two weeks keeps shifts at the same wall-clock time.
    const weekBack = (instant: Date) =>
      zonedDayStart(addDateKey(zonedDayKey(instant, timezone), -7), timezone);
    const sourceStart = weekBack(targetStart);
    const sourceEnd = weekBack(targetEnd);

    const [sourceShifts, targetShifts, workers, jobs] = await Promise.all([
      prisma.shift.findMany({
        where: { teamId, start: { gte: sourceStart, lt: sourceEnd } },
        include: { breaks: true, responsibilities: true },
        orderBy: { start: "asc" },
      }),
      prisma.shift.findMany({
        where: { teamId, start: { gte: targetStart, lt: targetEnd } },
        select: { userId: true, published: true, start: true, stop: true },
      }),
      prisma.worker.findMany({
        where: { teamId },
        select: {
          userId: true,
          user: {
            select: {
              directoryEntries: {
                where: { companyId },
                select: { deactivated: true },
              },
            },
          },
        },
      }),
      prisma.job.findMany({
        where: { teamId },
        select: { id: true },
      }),
    ]);

    const activeUserIds = new Set(
      workers
        .filter((row) => !row.user.directoryEntries.some((entry) => entry.deactivated))
        .map((row) => row.userId),
    );
    const loans = await prisma.employeeLoan.findMany({
      where: { companyId, active: true },
      select: {
        userId: true,
        user: {
          select: {
            homeCompanyId: true,
            directoryEntries: { select: { companyId: true, deactivated: true } },
          },
        },
      },
    });
    for (const loan of loans) {
      const home = loan.user.directoryEntries.find(
        (entry) => entry.companyId === loan.user.homeCompanyId,
      );
      if (!home?.deactivated) activeUserIds.add(loan.userId);
    }
    const validJobIds = new Set(jobs.map((job) => job.id));
    const loanedIds = new Set(loans.map((loan) => loan.userId));
    const assignmentRows = activeUserIds.size
      ? await prisma.employeeJob.findMany({
          where: { userId: { in: [...activeUserIds] }, job: { archived: false } },
          select: {
            userId: true,
            jobId: true,
            primary: true,
            job: { select: { teamId: true } },
          },
        })
      : [];
    const jobsByUser = new Map<string, { jobId: string; primary: boolean; teamId: string }[]>();
    for (const row of assignmentRows) {
      const list = jobsByUser.get(row.userId) ?? [];
      list.push({ jobId: row.jobId, primary: row.primary, teamId: row.job.teamId });
      jobsByUser.set(row.userId, list);
    }
    const copiedJobId = (userId: string | null, jobId: string | null) => {
      if (!userId) return jobId && validJobIds.has(jobId) ? jobId : null;
      const assigned = jobsByUser.get(userId) ?? [];
      const allowed = loanedIds.has(userId)
        ? assigned
        : assigned.filter((job) => job.teamId === teamId);
      if (jobId && allowed.some((job) => job.jobId === jobId)) return jobId;
      return allowed.find((job) => job.primary)?.jobId ?? null;
    };

    const copies = sourceShifts
      .filter((shift) => !shift.userId || activeUserIds.has(shift.userId))
      .map((shift) => {
        const slots = zonedShiftSlots(shift.start, shift.stop, timezone);
        const { start, stop } = datesFromSlots(
          addDateKey(slots.dayKey, 7),
          slots.startSlot,
          slots.stopSlot,
          timezone,
        );
        const offsetMs = start.getTime() - shift.start.getTime();
        const responsibilityIds = shift.responsibilities.map((row) => row.responsibilityId);
        const jobId = copiedJobId(shift.userId, shift.jobId);
        return {
          userId: shift.userId && jobId ? shift.userId : null,
          jobId,
          published: shift.published,
          start,
          stop,
          breaks: offsetBreaks(shift.breaks, offsetMs),
          responsibilityIds,
        };
      });

    await assertScheduleDayEditable(companyId, teamId, [
      ...targetShifts.map((shift) => shift.start),
      ...copies.map((shift) => shift.start),
    ]);

    for (const copy of copies) {
      validateShiftTimes(copy.start, copy.stop);
      assertShiftWithinHours(template, copy.start, copy.stop, timezone);
    }
    const allResponsibilityIds = [...new Set(copies.flatMap((copy) => copy.responsibilityIds))];
    await assertResponsibilities(companyId, allResponsibilityIds, allResponsibilityIds);

    const rows = copies.map((copy) => ({ ...copy, id: randomUUID() }));
    const assignedIds = [...new Set(rows.flatMap((row) => (row.userId ? [row.userId] : [])))];

    // A handful of statements, whatever the size of the week, so the
    // transaction (and its locks on this team's week) stays short.
    await prisma.$transaction(async (tx) => {
      await lockPeopleSchedules(tx, assignedIds);
      await tx.shift.deleteMany({
        where: { teamId, start: { gte: targetStart, lt: targetEnd } },
      });
      if (assignedIds.length) {
        const existing = await tx.shift.findMany({
          where: {
            userId: { in: assignedIds },
            start: { lt: new Date(targetEnd.getTime() + MAX_SHIFT_MS), gt: new Date(targetStart.getTime() - 2 * MAX_SHIFT_MS) },
          },
          select: {
            userId: true,
            start: true,
            stop: true,
            team: { select: { companyId: true, company: { select: { name: true } } } },
          },
        });
        const placed: { userId: string; start: Date; stop: Date; companyId: string; companyName: string | null }[] =
          existing.map((shift) => ({
            userId: shift.userId!,
            start: shift.start,
            stop: shift.stop,
            companyId: shift.team.companyId,
            companyName: shift.team.company.name,
          }));
        for (const row of rows) {
          if (!row.userId) continue;
          const conflict = placed.find(
            (other) => other.userId === row.userId && other.start < row.stop && other.stop > row.start,
          );
          if (conflict) {
            throw new Error(overlapShiftError(conflict.companyName, conflict.companyId === companyId));
          }
          placed.push({ userId: row.userId, start: row.start, stop: row.stop, companyId, companyName: null });
        }
      }
      await tx.shift.createMany({
        data: rows.map((row) => ({
          id: row.id,
          teamId,
          userId: row.userId,
          jobId: row.jobId,
          published: row.published,
          start: row.start,
          stop: row.stop,
        })),
      });
      const breaks = rows.flatMap((row) =>
        row.breaks.map((item) => ({ shiftId: row.id, start: item.start, stop: item.stop })),
      );
      if (breaks.length) await tx.shiftBreak.createMany({ data: breaks });
      const duties = rows.flatMap((row) =>
        row.responsibilityIds.map((responsibilityId) => ({ shiftId: row.id, responsibilityId })),
      );
      if (duties.length) await tx.shiftResponsibility.createMany({ data: duties, skipDuplicates: true });
    });

    const now = new Date();
    const removedByUser = new Map<string, typeof targetShifts>();
    for (const shift of targetShifts) {
      if (shift.userId && shift.published && shift.start > now) {
        const list = removedByUser.get(shift.userId) ?? [];
        list.push(shift);
        removedByUser.set(shift.userId, list);
      }
    }
    const addedByUser = new Map<string, typeof copies>();
    for (const shift of copies) {
      if (shift.userId && shift.published && shift.start > now) {
        const list = addedByUser.get(shift.userId) ?? [];
        list.push(shift);
        addedByUser.set(shift.userId, list);
      }
    }
    inBackground("copy notices", async () => {
      await eachInBatches([...removedByUser], 4, ([userId, shifts]) => notifyRemovedShifts(userId, shifts));
      await eachInBatches([...addedByUser], 4, ([userId, shifts]) => notifyNewShifts(userId, shifts));
    });

    revalidateScheduling(companyId, teamId);
    return { ok: true as const, count: copies.length };
  } catch (error) {
    const shown = userFacingMessage(error);
    if (shown) return { error: shown };
    return { error: "Could not copy last period." };
  }
}

export async function deleteShiftAction(
  companyId: string,
  teamId: string,
  shiftId: string,
) {
  try {
    await requirePermission(companyId, "schedule", "edit");
    await assertTeamInCompany(companyId, teamId);
    const orig = await prisma.shift.findFirst({
      where: { id: shiftId, teamId },
    });
    if (!orig) return { error: "Shift not found." };
    await assertScheduleDayEditable(companyId, teamId, [orig.start]);
    await prisma.shift.delete({ where: { id: shiftId } });
    await notifyShiftDeleted(orig);
    revalidateScheduling(companyId, teamId);
    return { ok: true as const };
  } catch (error) {
    const shown = userFacingMessage(error);
    if (shown) return { error: shown };
    return { error: "Could not delete shift." };
  }
}

export async function bulkPublishShiftsAction(
  companyId: string,
  teamId: string,
  published: boolean,
  startIso: string,
  endIso: string,
) {
  try {
    await requirePermission(companyId, "schedule", "edit");
    await assertTeamInCompany(companyId, teamId);
    const start = new Date(startIso);
    const end = new Date(endIso);
    const shifts = await prisma.shift.findMany({
      where: { teamId, start: { gte: start, lt: end } },
    });

    let targets = shifts;
    if (published) {
      const lock = await getScheduleLock(companyId);
      const draftsOnLockedDays: string[] = [];
      targets = [];
      for (const shift of shifts) {
        const day = shiftDayKey(shift.start, lock.timezone);
        if (isLockedScheduleDay(day, lock.today, lock.locked)) {
          if (!shift.published) draftsOnLockedDays.push(shift.id);
          continue;
        }
        targets.push(shift);
      }
      if (draftsOnLockedDays.length) {
        await prisma.shift.deleteMany({ where: { id: { in: draftsOnLockedDays } } });
      }
    } else {
      await assertScheduleDayEditable(
        companyId,
        teamId,
        shifts.map((shift) => shift.start),
      );
    }

    const now = new Date();
    const notifs = new Map<string, typeof shifts>();
    for (const shift of targets) {
      if (shift.userId && shift.published !== published && shift.start > now) {
        const list = notifs.get(shift.userId) ?? [];
        list.push(shift);
        notifs.set(shift.userId, list);
      }
    }

    const targetIds = targets.filter((shift) => shift.published !== published).map((shift) => shift.id);
    if (targetIds.length) {
      await prisma.shift.updateMany({
        where: { id: { in: targetIds } },
        data: { published },
      });
    }

    // Emails and texts (with a schedule image each) go out after the
    // response, a few people at a time, so publishing doesn't wait on them.
    inBackground("publish notices", () =>
      eachInBatches([...notifs], 4, async ([userId, userShifts]) => {
        if (published) {
          await notifyNewShifts(userId, userShifts);
          await notifyPublishedSchedule({
            companyId,
            teamId,
            userId,
            rangeStart: start,
          });
        } else {
          await notifyRemovedShifts(userId, userShifts);
        }
      }),
    );
    if (published && notifs.size) {
      await Promise.all(
        [...notifs].map(([userId, userShifts]) =>
          pushToUsers([userId], {
            title: "New schedule posted",
            body: `You have ${userShifts.length} new shift${userShifts.length === 1 ? "" : "s"}. Tap to see your schedule.`,
            url: `/app/companies/${companyId}/teams/${teamId}/scheduling`,
            tag: `schedule-${teamId}`,
          }),
        ),
      );
    }

    revalidateScheduling(companyId, teamId);
    return { ok: true as const };
  } catch (error) {
    const shown = userFacingMessage(error);
    if (shown) return { error: shown };
    return { error: "Could not publish shifts." };
  }
}

/**
 * Delete this team's shifts that start in the range (a day or a week). With
 * `includePublished` false only drafts go. Shifts on locked days stay. People
 * who lose a published future shift are told, as with a single delete.
 */
export async function clearShiftsAction(
  companyId: string,
  teamId: string,
  startIso: string,
  endIso: string,
  includePublished: boolean,
) {
  try {
    await requirePermission(companyId, "schedule", "edit");
    await assertTeamInCompany(companyId, teamId);
    const start = new Date(startIso);
    const end = new Date(endIso);
    if (
      Number.isNaN(start.getTime()) ||
      Number.isNaN(end.getTime()) ||
      end <= start ||
      end.getTime() - start.getTime() > 8 * 86_400_000
    ) {
      return { error: "Choose a day or a week to clear." };
    }
    const shifts = await prisma.shift.findMany({
      where: {
        teamId,
        start: { gte: start, lt: end },
        ...(includePublished ? {} : { published: false }),
      },
    });
    const lock = await getScheduleLock(companyId);
    const targets = shifts.filter(
      (shift) => !isLockedScheduleDay(shiftDayKey(shift.start, lock.timezone), lock.today, lock.locked),
    );
    const skipped = shifts.length - targets.length;
    if (targets.length) {
      await prisma.shift.deleteMany({ where: { id: { in: targets.map((shift) => shift.id) } } });
    }

    const now = new Date();
    const removedByUser = new Map<string, typeof targets>();
    for (const shift of targets) {
      if (shift.userId && shift.published && shift.start > now) {
        const list = removedByUser.get(shift.userId) ?? [];
        list.push(shift);
        removedByUser.set(shift.userId, list);
      }
    }
    for (const [userId, removed] of removedByUser) {
      await notifyRemovedShifts(userId, removed);
    }

    revalidateScheduling(companyId, teamId);
    return { ok: true as const, deleted: targets.length, skipped };
  } catch (error) {
    const shown = userFacingMessage(error);
    if (shown) return { error: shown };
    return { error: "Could not clear shifts." };
  }
}
