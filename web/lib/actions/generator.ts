"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ActionError, assertTeamInCompany, can, requirePermission } from "@/lib/permissions";
import { hitRateLimit, isRateLimited } from "@/lib/rate-limit";
import { buildGeneratorContext } from "@/lib/generator/input";
import { runSolver } from "@/lib/generator/client";
import { checkSolverResult, type RunSummary } from "@/lib/generator/output";
import { buildShiftFacts, type ShiftFacts } from "@/lib/generator/facts";
import {
  describeRequest,
  isRequestKind,
  parseRequestParams,
  requestTouchesWeek,
  toRequestView,
} from "@/lib/generator/requests";
import { aiAvailable, aiErrorMessage, assertAiQuota } from "@/lib/ai/client";
import { interpretRequest, type RequestDraft } from "@/lib/ai/intake";
import { explainShift } from "@/lib/ai/explain";
import { addDateKey, isDateKey, zonedTodayKey } from "@/lib/scheduling/zoned";
import { workweekStartKey } from "@/lib/scheduling/range";

const GENERATE_LIMIT_PER_HOUR = 30;

function message(error: unknown, fallback: string) {
  if (error instanceof ActionError) return error.message;
  console.error("[generator]", error);
  return fallback;
}

function revalidate(companyId: string, teamId: string) {
  revalidatePath(`/app/companies/${companyId}/teams/${teamId}/scheduling`);
  revalidatePath(`/app/companies/${companyId}/settings`);
}

/**
 * Fill one week of one team with draft shifts. Published shifts, shifts a
 * manager made or changed, and locked or past days stay as they are; earlier
 * untouched generated drafts for the week are replaced.
 */
export async function generateWeekAction(companyId: string, teamId: string, weekStartKey: string) {
  try {
    const { user } = await requirePermission(companyId, "schedule", "edit");
    await assertTeamInCompany(companyId, teamId);
    const limitKey = `generate:${companyId}`;
    if (await isRateLimited(limitKey, GENERATE_LIMIT_PER_HOUR, 3_600_000)) {
      return { error: "The schedule has been generated many times in the last hour. Try again later." };
    }
    await hitRateLimit(limitKey, 3_600_000);

    const ctx = await buildGeneratorContext(companyId, teamId, weekStartKey);
    if (!ctx.openDayKeys.length) {
      return { error: "Every day of this week is closed, locked or in the past." };
    }
    const result = await runSolver(ctx.input);
    if (result.status !== "OPTIMAL" && result.status !== "FEASIBLE") {
      console.error("[generator] solver status", result.status, result.error);
      return { error: "The generator could not find a schedule in time. Try again." };
    }
    const { shifts, summary } = checkSolverResult(ctx, result);
    const facts = buildShiftFacts(ctx, shifts);
    const runId = randomUUID();

    await prisma.$transaction([
      prisma.shift.deleteMany({ where: { id: { in: ctx.replaceIds }, published: false, teamId } }),
      prisma.scheduleRun.create({
        data: {
          id: runId,
          companyId,
          teamId,
          weekStartKey: ctx.weekStartKey,
          createdById: user.id,
          status: result.status.toLowerCase(),
          summary: summary as unknown as Prisma.InputJsonValue,
          facts: facts as unknown as Prisma.InputJsonValue,
        },
      }),
      prisma.shift.createMany({
        data: shifts.map((shift) => ({
          id: shift.id,
          teamId,
          jobId: shift.jobId,
          userId: shift.userId,
          start: shift.start,
          stop: shift.stop,
          published: false,
          generatedRunId: runId,
        })),
      }),
      prisma.shiftBreak.createMany({
        data: shifts.flatMap((shift) =>
          shift.breaks.map((item) => ({ shiftId: shift.id, start: item.start, stop: item.stop })),
        ),
      }),
    ]);

    revalidate(companyId, teamId);
    return { ok: true as const, summary };
  } catch (error) {
    return { error: message(error, "Could not generate the schedule.") };
  }
}

/** What the Generate week dialog shows before it runs. */
export async function generatorInfoAction(companyId: string, teamId: string, weekStartKey: string) {
  try {
    await requirePermission(companyId, "schedule", "edit");
    await assertTeamInCompany(companyId, teamId);
    const company = await prisma.company.findUnique({
      where: { id: companyId },
      select: { aiEnabled: true, defaultDayWeekStarts: true, defaultTimezone: true },
    });
    if (!company || !isDateKey(weekStartKey)) return { error: "Choose a week to generate." };
    const startKey = workweekStartKey(weekStartKey, company.defaultDayWeekStarts);
    const [rows, staffing, lastRun] = await Promise.all([
      prisma.scheduleRequest.findMany({
        where: {
          companyId,
          active: true,
          OR: [{ teamId: null }, { teamId }],
          startDate: { lte: new Date(`${addDateKey(startKey, 6)}T00:00:00Z`) },
          endDate: { gte: new Date(`${startKey}T00:00:00Z`) },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.staffingRequirement.count({ where: { job: { teamId, archived: false }, count: { gt: 0 } } }),
      prisma.scheduleRun.findFirst({
        where: { companyId, teamId, weekStartKey: startKey },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true, summary: true },
      }),
    ]);
    const requests = rows
      .flatMap((row) => {
        const view = toRequestView(row);
        return view && requestTouchesWeek(view, startKey) ? [view] : [];
      })
      .map((view) => ({ id: view.id, summary: view.summary }));
    return {
      ok: true as const,
      weekStartKey: startKey,
      aiEnabled: aiAvailable(company),
      hasStaffing: staffing > 0,
      requests,
      lastRun: lastRun ? { createdAt: lastRun.createdAt.toISOString(), summary: lastRun.summary as unknown as RunSummary } : null,
    };
  } catch (error) {
    return { error: message(error, "Could not load the generator.") };
  }
}

/** Read a manager's sentence with Claude. Returns drafts to confirm; saves nothing. */
export async function interpretRequestAction(companyId: string, teamId: string, weekStartKey: string, text: string) {
  try {
    await requirePermission(companyId, "schedule", "edit");
    await assertTeamInCompany(companyId, teamId);
    const trimmed = String(text ?? "").trim();
    if (!trimmed) return { error: "Describe the request first." };
    if (trimmed.length > 1000) return { error: "Keep the request under 1,000 characters." };
    const company = await prisma.company.findUnique({
      where: { id: companyId },
      select: { aiEnabled: true, defaultTimezone: true, defaultDayWeekStarts: true },
    });
    if (!aiAvailable(company)) return { error: "The AI assistant is off for this company." };
    await assertAiQuota(companyId);

    const ctx = await buildGeneratorContext(companyId, teamId, weekStartKey);
    const result = await interpretRequest(trimmed, {
      today: zonedTodayKey(ctx.timezone),
      weekStartKey: ctx.weekStartKey,
      timezone: ctx.timezone,
      people: ctx.employees.map((employee) => ({
        id: employee.id,
        name: employee.name,
        jobs: employee.jobs.map((job) => job.name),
      })),
      jobs: ctx.jobs.map((job) => ({ id: job.id, name: job.name })),
      shapes: ctx.shapes,
    });
    return { ok: true as const, ...result };
  } catch (error) {
    return { error: aiErrorMessage(error) };
  }
}

/** Save requests the manager confirmed. Everything is checked again here. */
export async function saveScheduleRequestsAction(
  companyId: string,
  teamId: string,
  drafts: RequestDraft[],
  sourceText: string,
) {
  try {
    const { user } = await requirePermission(companyId, "schedule", "edit");
    await assertTeamInCompany(companyId, teamId);
    if (!Array.isArray(drafts) || !drafts.length) return { error: "Nothing to save." };
    if (drafts.length > 10) return { error: "Save at most 10 requests at a time." };
    const [jobs, people] = await Promise.all([
      prisma.job.findMany({ where: { teamId, archived: false }, select: { id: true, name: true } }),
      prisma.user.findMany({
        where: {
          id: { in: drafts.flatMap((draft) => (draft.userId ? [String(draft.userId)] : [])) },
          OR: [{ directoryEntries: { some: { companyId } } }, { loans: { some: { companyId, active: true } } }],
        },
        select: { id: true, name: true, email: true },
      }),
    ]);
    const jobById = new Map(jobs.map((job) => [job.id, job]));
    const personById = new Map(people.map((person) => [person.id, person]));
    const rows: Prisma.ScheduleRequestCreateManyInput[] = [];
    for (const draft of drafts) {
      const kind = String(draft.kind ?? "");
      if (!isRequestKind(kind)) return { error: "A request has an unknown kind." };
      const person = draft.userId ? personById.get(String(draft.userId)) : null;
      const job = draft.jobId ? jobById.get(String(draft.jobId)) : null;
      if (kind !== "staffing_change" && !person) return { error: "A request names someone who is not in this company." };
      if (draft.jobId && !job) return { error: "A request names a job that is not on this team." };
      if (kind === "staffing_change" && !job) return { error: "A staffing change needs a job." };
      if (!isDateKey(draft.startDate) || !isDateKey(draft.endDate) || draft.endDate < draft.startDate) {
        return { error: "A request has invalid dates." };
      }
      const params = parseRequestParams(draft.params);
      const names = { person: person ? person.name || person.email : null, job: job?.name ?? null };
      rows.push({
        companyId,
        teamId,
        userId: person?.id ?? null,
        jobId: job?.id ?? null,
        kind,
        params: params as Prisma.InputJsonValue,
        startDate: new Date(`${draft.startDate}T00:00:00Z`),
        endDate: new Date(`${draft.endDate}T00:00:00Z`),
        sourceText: String(sourceText ?? "").slice(0, 1000),
        summary: describeRequest({ kind, params, startDate: draft.startDate, endDate: draft.endDate }, names),
        createdById: user.id,
      });
    }
    await prisma.scheduleRequest.createMany({ data: rows });
    revalidate(companyId, teamId);
    return { ok: true as const, count: rows.length };
  } catch (error) {
    return { error: message(error, "Could not save the requests.") };
  }
}

/** Stop following a request. Schedule editors and staffing editors can do this. */
export async function removeScheduleRequestAction(companyId: string, requestId: string) {
  try {
    let allowed = false;
    try {
      await requirePermission(companyId, "schedule", "edit");
      allowed = true;
    } catch {
      const { access } = await requirePermission(companyId, "staffing", "view");
      allowed = can(access, "staffing", "edit");
    }
    if (!allowed) return { error: "You do not have permission to do that." };
    const row = await prisma.scheduleRequest.findFirst({ where: { id: requestId, companyId }, select: { teamId: true } });
    if (!row) return { error: "Request not found." };
    await prisma.scheduleRequest.update({ where: { id: requestId }, data: { active: false } });
    revalidatePath(`/app/companies/${companyId}/settings`);
    if (row.teamId) revalidatePath(`/app/companies/${companyId}/teams/${row.teamId}/scheduling`);
    return { ok: true as const };
  } catch (error) {
    return { error: message(error, "Could not remove the request.") };
  }
}

/** "Why this shift?": the facts saved with the run, plus Claude's wording when asked. */
export async function explainShiftAction(companyId: string, teamId: string, shiftId: string, useAi: boolean) {
  try {
    await requirePermission(companyId, "schedule", "edit");
    const shift = await prisma.shift.findFirst({
      where: { id: shiftId, teamId, team: { companyId } },
      select: { generatedRunId: true, generatedRun: { select: { id: true, facts: true } } },
    });
    if (!shift?.generatedRun) return { error: "This shift was not made by the generator, or it has been changed since." };
    const all = (shift.generatedRun.facts ?? {}) as Record<string, ShiftFacts>;
    const facts = all[shiftId];
    if (!facts) return { error: "No explanation was saved for this shift." };
    const company = await prisma.company.findUnique({ where: { id: companyId }, select: { aiEnabled: true } });
    const ai = aiAvailable(company);
    if (!useAi || !ai || facts.ai) {
      return { ok: true as const, lines: facts.lines, text: ai ? (facts.ai ?? null) : null, aiEnabled: ai };
    }
    try {
      await assertAiQuota(companyId);
      const text = await explainShift(facts.lines);
      if (text) {
        // Cache the wording so the next open does not call Claude again.
        await prisma.scheduleRun.update({
          where: { id: shift.generatedRun.id },
          data: { facts: { ...all, [shiftId]: { ...facts, ai: text } } as unknown as Prisma.InputJsonValue },
        });
      }
      return { ok: true as const, lines: facts.lines, text: text || null, aiEnabled: ai };
    } catch (error) {
      return { ok: true as const, lines: facts.lines, text: null, aiEnabled: ai, aiError: aiErrorMessage(error) };
    }
  } catch (error) {
    return { error: message(error, "Could not load the explanation.") };
  }
}

/** Requests the generator follows from today on, for Settings. */
export async function listScheduleRequestsAction(companyId: string) {
  try {
    await requirePermission(companyId, "staffing", "view");
    const company = await prisma.company.findUnique({ where: { id: companyId }, select: { defaultTimezone: true } });
    const today = zonedTodayKey(company?.defaultTimezone || "UTC");
    const rows = await prisma.scheduleRequest.findMany({
      where: { companyId, active: true, endDate: { gte: new Date(`${today}T00:00:00Z`) } },
      orderBy: { startDate: "asc" },
    });
    return { ok: true as const, requests: rows.map((row) => ({ id: row.id, summary: row.summary, sourceText: row.sourceText })) };
  } catch (error) {
    return { error: message(error, "Could not load requests.") };
  }
}
