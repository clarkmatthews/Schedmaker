import { formatInTimeZone } from "date-fns-tz";
import { prisma } from "@/lib/db";
import { ActionError } from "@/lib/permissions";
import { loadEmployeeBoard } from "@/lib/employee-board";
import { loadShiftSwapBoard } from "@/lib/shift-swap";
import { entrySummary, toUnavailableEntry } from "@/lib/scheduling/availability";
import { addDateKey, isDateKey, zonedDayStart, zonedTodayKey } from "@/lib/scheduling/zoned";
import { allocateOvertime, parseOvertimeRules, type OvertimeSplit } from "@/lib/scheduling/labor-rules";
import { workweekStartKey } from "@/lib/scheduling/range";
import { resolvePayRate } from "@/lib/scheduling/totals";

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
  options: { labor?: { weekStarts: string } } = {},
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
      job: { select: { name: true, hourlyRate: true } },
      user: { select: { id: true, name: true, email: true } },
      breaks: true,
    },
    orderBy: [{ start: "asc" }],
    take: 2000,
  });
  const labor = options.labor
    ? await laborFor(companyId, timezone, options.labor.weekStarts, from, to, rows)
    : null;
  const shifts = rows.map((row) => {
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
      ...(labor ? labor.shift(row) : {}),
    };
  });
  return { timezone, from, to, shifts, ...(labor ? { labor: labor.summary(shifts) } : {}) };
}

type LaborRow = {
  id: string;
  start: Date;
  stop: Date;
  userId: string | null;
  job: { name: string; hourlyRate: unknown } | null;
  user: { id: string; name: string | null; email: string } | null;
  breaks: { start: Date; stop: Date }[];
};

function asTimed(row: { id: string; start: Date; stop: Date; userId: string | null; breaks: { start: Date; stop: Date }[] }) {
  return {
    id: row.id,
    start: row.start.toISOString(),
    stop: row.stop.toISOString(),
    userId: row.userId,
    breaks: row.breaks.map((item) => ({ start: item.start.toISOString(), stop: item.stop.toISOString() })),
  };
}

function money(amount: number) {
  return Math.round(amount * 100) / 100;
}

/**
 * Pay rates, overtime and estimated labor cost, worked out the way the
 * schedule page's labor summary does: the person's rate in this company
 * (or their home company's rate when they're on loan), else the job's rate;
 * overtime at 1.5x under the company's overtime rules, counting each
 * person's whole workweek in every company; unassigned shifts cost nothing.
 */
async function laborFor(
  companyId: string,
  timezone: string,
  weekStarts: string,
  from: string,
  to: string,
  rows: LaborRow[],
) {
  const people = [...new Set(rows.flatMap((row) => (row.userId ? [row.userId] : [])))];
  const weekFrom = workweekStartKey(from, weekStarts);
  const weekTo = addDateKey(workweekStartKey(to, weekStarts), 7);
  const [company, personShifts, users] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { overtimeRules: true } }),
    people.length
      ? prisma.shift.findMany({
          where: {
            userId: { in: people },
            start: { lt: zonedDayStart(weekTo, timezone) },
            stop: { gt: zonedDayStart(weekFrom, timezone) },
          },
          select: { id: true, start: true, stop: true, userId: true, breaks: true },
        })
      : [],
    people.length
      ? prisma.user.findMany({
          where: { id: { in: people } },
          select: {
            id: true,
            homeCompanyId: true,
            directoryEntries: { select: { companyId: true, hourlyRate: true } },
          },
        })
      : [],
  ]);

  const personRate = new Map<string, number | null>();
  for (const user of users) {
    const local = user.directoryEntries.find((entry) => entry.companyId === companyId);
    const home = user.directoryEntries.find((entry) => entry.companyId === user.homeCompanyId);
    const raw = local ? local.hourlyRate : home?.hourlyRate;
    const rate = raw == null ? null : Number(raw);
    personRate.set(user.id, rate != null && Number.isFinite(rate) && rate > 0 ? rate : null);
  }

  const timed = new Map(personShifts.map((row) => [row.id, asTimed(row)]));
  for (const row of rows) if (!timed.has(row.id)) timed.set(row.id, asTimed(row));
  const splits: Map<string, OvertimeSplit> = allocateOvertime(
    [...timed.values()],
    parseOvertimeRules(company?.overtimeRules),
    timezone,
    weekStarts,
  );

  type Figures = { payRate: number | null; regularHours: number; overtimeHours: number; estimatedCost: number | null };
  const figures = new Map<string, Figures>();
  for (const row of rows) {
    const split = splits.get(row.id) ?? { regularMs: 0, otMs: 0 };
    const jobRate = row.job?.hourlyRate == null ? null : Number(row.job.hourlyRate);
    const payRate = row.userId ? resolvePayRate(personRate.get(row.userId), jobRate) : null;
    figures.set(row.id, {
      payRate,
      regularHours: hours(split.regularMs),
      overtimeHours: hours(split.otMs),
      estimatedCost:
        payRate == null
          ? null
          : money((split.regularMs / 3_600_000) * payRate + (split.otMs / 3_600_000) * payRate * 1.5),
    });
  }

  return {
    shift(row: { id: string }) {
      return figures.get(row.id)!;
    },
    summary(shifts: Array<{ shiftId: string; person: string | null; personId: string | null; job: string | null }>) {
      let cost = 0;
      let regular = 0;
      let overtime = 0;
      let withoutRate = 0;
      const byPerson = new Map<string, { person: string; hours: number; overtimeHours: number; estimatedCost: number }>();
      const byJob = new Map<string, { job: string; hours: number; estimatedCost: number }>();
      for (const shift of shifts) {
        const item = figures.get(shift.shiftId)!;
        regular += item.regularHours;
        overtime += item.overtimeHours;
        if (!shift.person || !shift.personId) continue;
        if (item.estimatedCost == null) withoutRate += 1;
        const amount = item.estimatedCost ?? 0;
        cost += amount;
        const person = byPerson.get(shift.personId) ?? { person: shift.person, hours: 0, overtimeHours: 0, estimatedCost: 0 };
        person.hours += item.regularHours + item.overtimeHours;
        person.overtimeHours += item.overtimeHours;
        person.estimatedCost += amount;
        byPerson.set(shift.personId, person);
        const jobName = shift.job ?? "No job";
        const job = byJob.get(jobName) ?? { job: jobName, hours: 0, estimatedCost: 0 };
        job.hours += item.regularHours + item.overtimeHours;
        job.estimatedCost += amount;
        byJob.set(jobName, job);
      }
      const tidy = <T extends { hours: number; estimatedCost: number; overtimeHours?: number }>(item: T) => ({
        ...item,
        hours: Math.round(item.hours * 100) / 100,
        ...(item.overtimeHours != null ? { overtimeHours: Math.round(item.overtimeHours * 100) / 100 } : {}),
        estimatedCost: money(item.estimatedCost),
      });
      return {
        currency: "USD",
        note: "Estimate: hours times pay rate, overtime at 1.5x. Unassigned shifts and people without a pay rate add nothing.",
        hours: Math.round((regular + overtime) * 100) / 100,
        overtimeHours: Math.round(overtime * 100) / 100,
        estimatedCost: money(cost),
        assignedShiftsWithoutPayRate: withoutRate,
        byPerson: [...byPerson.values()].map(tidy).sort((a, b) => b.estimatedCost - a.estimatedCost),
        byJob: [...byJob.values()].map(tidy).sort((a, b) => b.estimatedCost - a.estimatedCost),
      };
    },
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
