"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ActionError, assertTeamInCompany, requirePermission } from "@/lib/permissions";
import { WEEKDAYS, type Weekday } from "@/lib/utils";
import { SLOTS_PER_DAY } from "@/lib/scheduling/time-grid";
import { parseShiftLengthRules } from "@/lib/scheduling/generator-rules";

const MAX_STAFF_PER_HOUR = 99;

function parseJson(formData: FormData, key: string): unknown {
  const raw = String(formData.get(key) ?? "");
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    throw new ActionError("The form could not be read. Reload the page and try again.");
  }
}

function asWeekdays(value: unknown): Weekday[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is Weekday => WEEKDAYS.includes(item as Weekday)))];
}

/**
 * Replace the staffing needs of one team for the given weekdays with one grid.
 * `grid` is `{ [jobId]: { [hour]: count } }`, hours 0–23 in company time.
 * Saving the same grid to several weekdays is how "copy to other days" works.
 */
export async function saveStaffingAction(companyId: string, teamId: string, formData: FormData) {
  try {
    await requirePermission(companyId, "staffing", "edit");
    await assertTeamInCompany(companyId, teamId);
    const weekdays = asWeekdays(parseJson(formData, "weekdays"));
    if (!weekdays.length) return { error: "Choose at least one weekday." };
    const grid = parseJson(formData, "grid");
    if (!grid || typeof grid !== "object" || Array.isArray(grid)) {
      return { error: "Staffing could not be saved." };
    }

    const jobs = await prisma.job.findMany({ where: { teamId }, select: { id: true } });
    const teamJobIds = new Set(jobs.map((job) => job.id));
    const cells: { jobId: string; hour: number; count: number }[] = [];
    for (const [jobId, hours] of Object.entries(grid as Record<string, unknown>)) {
      if (!teamJobIds.has(jobId)) return { error: "A job on this form is not on this team." };
      if (!hours || typeof hours !== "object") continue;
      for (const [hourKey, value] of Object.entries(hours as Record<string, unknown>)) {
        const hour = Number(hourKey);
        const count = Number(value);
        if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
        if (!Number.isFinite(count) || count < 0 || count > MAX_STAFF_PER_HOUR || !Number.isInteger(count)) {
          return { error: `Head counts must be whole numbers from 0 to ${MAX_STAFF_PER_HOUR}.` };
        }
        if (count > 0) cells.push({ jobId, hour, count });
      }
    }

    await prisma.$transaction([
      prisma.staffingRequirement.deleteMany({
        where: { jobId: { in: [...teamJobIds] }, weekday: { in: weekdays } },
      }),
      prisma.staffingRequirement.createMany({
        data: weekdays.flatMap((weekday) => cells.map((cell) => ({ ...cell, weekday }))),
      }),
    ]);
    revalidatePath(`/app/companies/${companyId}/settings`);
    return { ok: true as const };
  } catch (error) {
    if (error instanceof ActionError) return { error: error.message };
    return { error: "Could not save staffing." };
  }
}

type ShapeInput = {
  name: string;
  startSlot: number;
  endSlot: number;
  jobIds: string[];
  weekdays: Weekday[];
};

/**
 * Replace the company's shift shapes and shift length limits. `shapes` is the
 * whole list; shapes not in it are removed.
 */
export async function saveShiftShapesAction(companyId: string, formData: FormData) {
  try {
    await requirePermission(companyId, "staffing", "edit");
    const lengths = parseShiftLengthRules(parseJson(formData, "shiftLengthRules"));
    const rawShapes = parseJson(formData, "shapes");
    if (!Array.isArray(rawShapes)) return { error: "Shift shapes could not be saved." };
    if (rawShapes.length > 50) return { error: "Keep it to 50 shift shapes or fewer." };

    const companyJobs = await prisma.job.findMany({
      where: { team: { companyId } },
      select: { id: true },
    });
    const companyJobIds = new Set(companyJobs.map((job) => job.id));
    const shapes: ShapeInput[] = [];
    for (const item of rawShapes) {
      const raw = (item ?? {}) as Record<string, unknown>;
      const name = String(raw.name ?? "").trim().slice(0, 40);
      const startSlot = Number(raw.startSlot);
      const endSlot = Number(raw.endSlot);
      if (!name) return { error: "Every shift shape needs a name." };
      if (
        !Number.isInteger(startSlot) ||
        !Number.isInteger(endSlot) ||
        startSlot < 0 ||
        startSlot >= SLOTS_PER_DAY ||
        endSlot <= startSlot ||
        endSlot > startSlot + 23 * 4
      ) {
        return { error: `“${name}” needs an end after its start, at most 23 hours later.` };
      }
      const jobIds = Array.isArray(raw.jobIds)
        ? [...new Set(raw.jobIds.map(String))].filter((id) => companyJobIds.has(id))
        : [];
      shapes.push({ name, startSlot, endSlot, jobIds, weekdays: asWeekdays(raw.weekdays) });
    }

    await prisma.$transaction([
      prisma.shiftShape.deleteMany({ where: { companyId } }),
      prisma.shiftShape.createMany({
        data: shapes.map((shape) => ({ companyId, ...shape })),
      }),
      prisma.company.update({
        where: { id: companyId },
        data: { shiftLengthRules: lengths as unknown as Prisma.InputJsonValue },
      }),
    ]);
    revalidatePath(`/app/companies/${companyId}/settings`);
    return { ok: true as const };
  } catch (error) {
    if (error instanceof ActionError) return { error: error.message };
    return { error: "Could not save shift shapes." };
  }
}
