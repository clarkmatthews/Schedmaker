import { formatInTimeZone } from "date-fns-tz";
import { prisma } from "@/lib/db";
import { ActionError } from "@/lib/permissions";
import { loadEmployeeBoard } from "@/lib/employee-board";
import { loadShiftSwapBoard } from "@/lib/shift-swap";
import { entrySummary, toUnavailableEntry } from "@/lib/scheduling/availability";
import { addDateKey, isDateKey, zonedDayStart, zonedTodayKey } from "@/lib/scheduling/zoned";

// Read-only views for AI agents. Times are in the company's time zone, as
// "YYYY-MM-DD" dates and "HH:mm" clock times, so an agent never has to do
// time zone math. Callers check scopes and role permissions first.

export const MAX_RANGE_DAYS = 31;

export type DateRange = { from: string; to: string };

/** Checks a from/to date range (inclusive) and returns its instants. */
export function resolveRange(range: Partial<DateRange>, timezone: string, defaultDays = 7) {
  const from = range.from ?? zonedTodayKey(timezone);
  const to = range.to ?? addDateKey(from, defaultDays - 1);
  if (!isDateKey(from) || !isDateKey(to)) throw new ActionError("Dates must look like 2026-12-31.");
  if (to < from) throw new ActionError("The end date is before the start date.");
  if (to > addDateKey(from, MAX_RANGE_DAYS - 1)) {
    throw new ActionError(`Ask for at most ${MAX_RANGE_DAYS} days at a time.`);
  }
  return {
    from,
    to,
    start: zonedDayStart(from, timezone),
    end: zonedDayStart(addDateKey(to, 1), timezone),
  };
}

function clock(instant: Date, timezone: string) {
  return formatInTimeZone(instant, timezone, "HH:mm");
}

function hours(ms: number) {
  return Math.round((ms / 3_600_000) * 100) / 100;
}

export async function listShifts(
  companyId: string,
  timezone: string,
  range: Partial<DateRange>,
  filter: { userId?: string; teamId?: string; publishedOnly: boolean },
) {
  const { from, to, start, end } = resolveRange(range, timezone);
  const rows = await prisma.shift.findMany({
    where: {
      team: { companyId, ...(filter.teamId ? { id: filter.teamId } : {}) },
      ...(filter.userId ? { userId: filter.userId } : {}),
      ...(filter.publishedOnly ? { published: true } : {}),
      start: { lt: end },
      stop: { gt: start },
    },
    include: {
      team: { select: { name: true } },
      job: { select: { name: true } },
      user: { select: { id: true, name: true, email: true } },
      breaks: true,
    },
    orderBy: [{ start: "asc" }],
    take: 2000,
  });
  return {
    timezone,
    from,
    to,
    shifts: rows.map((row) => {
      const breakMs = row.breaks.reduce(
        (sum, item) => sum + (item.stop.getTime() - item.start.getTime()),
        0,
      );
      return {
        shiftId: row.id,
        date: formatInTimeZone(row.start, timezone, "yyyy-MM-dd"),
        start: clock(row.start, timezone),
        end: clock(row.stop, timezone),
        team: row.team.name,
        job: row.job?.name ?? null,
        person: row.user ? row.user.name || row.user.email : null,
        personId: row.user?.id ?? null,
        published: row.published,
        hoursWithoutBreaks: hours(row.stop.getTime() - row.start.getTime() - breakMs),
        breaks: row.breaks.map((item) => ({
          start: clock(item.start, timezone),
          end: clock(item.stop, timezone),
        })),
      };
    }),
  };
}

export async function myProfile(userId: string, companyId: string) {
  const [user, directory, jobs] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } }),
    prisma.directory.findUnique({
      where: { companyId_userId: { companyId, userId } },
      select: {
        role: { select: { name: true } },
        minWeeklyHours: true,
        maxWeeklyHours: true,
        preferredWeeklyHours: true,
      },
    }),
    prisma.employeeJob.findMany({
      where: { userId, job: { archived: false, team: { companyId, archived: false } } },
      select: { primary: true, job: { select: { name: true, team: { select: { name: true } } } } },
    }),
  ]);
  const num = (value: unknown) => (value == null ? null : Number(value));
  return {
    name: user?.name ?? "",
    email: user?.email ?? "",
    role: directory?.role.name ?? null,
    weeklyHours: {
      min: num(directory?.minWeeklyHours),
      max: num(directory?.maxWeeklyHours),
      preferred: num(directory?.preferredWeeklyHours),
    },
    jobs: jobs.map((row) => ({ job: row.job.name, team: row.job.team.name, primary: row.primary })),
  };
}

export async function listTeams(companyId: string) {
  const teams = await prisma.team.findMany({
    where: { companyId, archived: false },
    include: { jobs: { where: { archived: false }, orderBy: { name: "asc" } } },
    orderBy: { name: "asc" },
  });
  return teams.map((team) => ({
    teamId: team.id,
    name: team.name,
    jobs: team.jobs.map((job) => ({ jobId: job.id, name: job.name })),
  }));
}

export async function listEmployees(companyId: string, options: { includePay: boolean }) {
  const board = await loadEmployeeBoard(companyId);
  return board.employees
    .filter((employee) => !employee.deactivated)
    .map((employee) => ({
      userId: employee.userId,
      name: employee.name || employee.email,
      email: employee.email,
      phone: employee.phoneNumber,
      role: employee.roleName,
      loaned: employee.loaned,
      weeklyHours: {
        min: employee.minWeeklyHours,
        max: employee.maxWeeklyHours,
        preferred: employee.preferredWeeklyHours,
      },
      jobs: employee.jobs.map((job) => ({
        job: job.jobName,
        team: job.teamName,
        primary: job.primary,
        ...(options.includePay ? { hourlyRate: job.hourlyRate } : {}),
      })),
      ...(options.includePay ? { hourlyRate: employee.hourlyRate } : {}),
    }));
}

/** Everyone who belongs to the company (directory or active loan). */
export async function companyMemberIds(companyId: string) {
  const [directory, loans] = await Promise.all([
    prisma.directory.findMany({ where: { companyId, deactivated: false }, select: { userId: true } }),
    prisma.employeeLoan.findMany({ where: { companyId, active: true }, select: { userId: true } }),
  ]);
  return new Set([...directory, ...loans].map((row) => row.userId));
}

export async function availabilityFor(userIds: string[]) {
  const rows = await prisma.unavailability.findMany({
    where: { userId: { in: userIds } },
    include: { user: { select: { name: true, email: true } } },
    orderBy: [{ userId: "asc" }, { kind: "asc" }, { weekday: "asc" }, { date: "asc" }],
  });
  return rows.flatMap((row) => {
    const entry = toUnavailableEntry(row);
    if (!entry) return [];
    return [
      {
        entryId: entry.id,
        personId: entry.userId,
        person: row.user.name || row.user.email,
        kind: entry.kind,
        date: entry.date,
        weekday: entry.weekday,
        allDay: entry.allDay,
        startMinutes: entry.startMinutes,
        endMinutes: entry.endMinutes,
        summary: entrySummary(entry),
      },
    ];
  });
}

export async function swapBoard(userId: string, companyId: string) {
  const board = await loadShiftSwapBoard(userId, companyId);
  return {
    myShiftsYouCanOffer: board.mine,
    myOpenOffers: board.mineOffers,
    shiftsYouCanAskFor: board.claimable,
    ...(board.canReview
      ? { requestsWaitingForApproval: board.approvals, offersNobodyAskedFor: board.unclaimedOffers }
      : {}),
  };
}
