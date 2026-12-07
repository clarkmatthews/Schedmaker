import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { ActionError } from "@/lib/permissions";
import { assertCanEditAvailability } from "@/lib/availability-access";

// Shared by the Availability page (server actions) and AI agents (MCP tools).
// Every function checks the actor's permission and throws ActionError.

export type UnavailabilityInput = {
  kind: string;
  /** YYYY-MM-DD, for kind "date". */
  date?: string | null;
  /** 0 = Sunday, for kind "weekday". */
  weekday?: number | null;
  allDay: boolean;
  /** Minutes after midnight, in 15-minute steps. */
  startMinutes?: number | null;
  endMinutes?: number | null;
};

export function isDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year!, (month ?? 1) - 1, day ?? 1));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === (month ?? 1) - 1 &&
    date.getUTCDate() === day
  );
}

function validMinutes(value: number | null | undefined, allowMidnightEnd: boolean) {
  if (value == null || !Number.isInteger(value) || value % 15 !== 0) return null;
  const max = allowMidnightEnd ? 24 * 60 : 24 * 60 - 15;
  if (value < 0 || value > max) return null;
  return value;
}

export async function revalidateAvailabilityFor(userId: string) {
  revalidatePath("/app/availability");
  const [directory, loans] = await Promise.all([
    prisma.directory.findMany({ where: { userId }, select: { companyId: true } }),
    prisma.employeeLoan.findMany({
      where: { userId, active: true },
      select: { companyId: true },
    }),
  ]);
  const companyIds = new Set([
    ...directory.map((row) => row.companyId),
    ...loans.map((row) => row.companyId),
  ]);
  for (const companyId of companyIds) {
    revalidatePath(`/app/companies/${companyId}`, "layout");
  }
}

type Normalized = {
  kind: "date" | "weekday";
  weekday: number | null;
  date: Date | null;
  allDay: boolean;
  startMinutes: number | null;
  endMinutes: number | null;
};

function normalize(input: UnavailabilityInput): Normalized {
  if (input.kind !== "date" && input.kind !== "weekday") {
    throw new ActionError("Choose a date or a weekday.");
  }
  let weekday: number | null = null;
  let date: Date | null = null;
  if (input.kind === "weekday") {
    weekday = input.weekday ?? NaN;
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
      throw new ActionError("Choose a day of the week.");
    }
  } else {
    const dateKey = input.date ?? "";
    if (!isDateKey(dateKey)) throw new ActionError("Choose a date.");
    date = new Date(`${dateKey}T00:00:00.000Z`);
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
  return { kind: input.kind, weekday, date, allDay: input.allDay, startMinutes, endMinutes };
}

/** Saves one unavailable time. Returns the new entry's id. */
export async function createUnavailability(
  actorId: string,
  targetUserId: string,
  input: UnavailabilityInput,
  options: { revalidate?: boolean } = {},
) {
  await assertCanEditAvailability(actorId, targetUserId);
  const data = normalize(input);
  const duplicate = await prisma.unavailability.findFirst({
    where: { userId: targetUserId, ...data },
    select: { id: true },
  });
  if (duplicate) throw new ActionError("That unavailable time is already saved.");
  const row = await prisma.unavailability.create({
    data: { userId: targetUserId, ...data },
    select: { id: true },
  });
  if (options.revalidate !== false) await revalidateAvailabilityFor(targetUserId);
  return row;
}

export async function deleteUnavailability(actorId: string, entryId: string) {
  const entry = await prisma.unavailability.findUnique({
    where: { id: entryId },
    select: { id: true, userId: true },
  });
  if (!entry) throw new ActionError("That entry is no longer there.");
  await assertCanEditAvailability(actorId, entry.userId);
  await prisma.unavailability.delete({ where: { id: entry.id } });
  await revalidateAvailabilityFor(entry.userId);
  return entry;
}
