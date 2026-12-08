import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { prisma } from "@/lib/db";
import { ActionError, can } from "@/lib/permissions";
import { scopeBlocker, type AgentScope } from "@/lib/oauth/scopes";
import { AgentDenied, runLogged, type AgentContext } from "@/lib/mcp/log";
import {
  availabilityFor,
  companyMemberIds,
  listEmployees,
  listShifts,
  listTeams,
  MAX_RANGE_DAYS,
  myProfile,
  resolveRange,
  swapBoard,
} from "@/lib/services/agent-reads";
import {
  createUnavailability,
  deleteUnavailability,
  revalidateAvailabilityFor,
} from "@/lib/services/availability";
import {
  approveClaim,
  cancelOffer,
  claimShift,
  denyClaim,
  offerShift,
  withdrawOffer,
} from "@/lib/services/shift-swaps";
import { addDateKey } from "@/lib/scheduling/zoned";

const dateKey = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe("A date in the company's time zone, like 2026-12-31.");
const clockTime = z
  .string()
  .regex(/^([01]\d|2[0-4]):(00|15|30|45)$/)
  .describe("A time like 09:00 or 17:30, in 15-minute steps. 24:00 means midnight at the end of the day.");
const range = {
  from: dateKey.optional().describe("First day, inclusive. Defaults to today."),
  to: dateKey
    .optional()
    .describe(`Last day, inclusive. Defaults to six days after from. At most ${MAX_RANGE_DAYS} days.`),
};

function minutesOf(value: string) {
  const [h, m] = value.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function requireScope(ctx: AgentContext, scope: AgentScope) {
  if (!ctx.auth.scopes.includes(scope)) {
    throw new AgentDenied(`This connection wasn't given the ${scope} permission.`);
  }
  const blocked = scopeBlocker(scope, ctx.access, ctx.company);
  if (blocked) throw new AgentDenied(blocked);
}

function requireRole(ok: boolean, message: string) {
  if (!ok) throw new AgentDenied(message);
}

/** Registers the tools this connection's scopes and the person's role allow. */
export function registerAgentTools(server: McpServer, ctx: AgentContext) {
  const { auth, company, access } = ctx;
  const has = (scope: AgentScope) =>
    auth.scopes.includes(scope) && scopeBlocker(scope, access, company) === null;
  const tz = company.defaultTimezone;
  const readOnly = { readOnlyHint: true, openWorldHint: false } as const;
  const writes = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
  // Pay rates and labor dollars follow the app: the schedule page shows its
  // labor summary to people whose role can edit the schedule.
  const laborOption = can(access, "schedule", "edit")
    ? { weekStarts: company.defaultDayWeekStarts }
    : undefined;

  // Every agent can see who it is acting as.
  server.registerTool(
    "get_my_profile",
    {
      title: "Who am I",
      description:
        "The person this connection acts as: name, role, jobs and weekly hour limits in this company, plus the company's time zone and what this connection may do.",
      inputSchema: z.object({}),
      annotations: readOnly,
    },
    async () =>
      runLogged(ctx, "get_my_profile", {}, async () => ({
        company: company.name,
        timezone: tz,
        weekStartsOn: company.defaultDayWeekStarts,
        today: resolveRange({}, tz).from,
        permissions: auth.scopes,
        ...(await myProfile(auth.userId, auth.companyId)),
      })),
  );

  if (has("schedule:own")) {
    server.registerTool(
      "get_my_shifts",
      {
        title: "My shifts",
        description:
          "Your published shifts between two dates, with start and end times in the company's time zone. If your role can edit the schedule, each shift also has its pay rate, regular and overtime hours and estimated cost, with totals under labor.",
        inputSchema: z.object(range),
        annotations: readOnly,
      },
      async (args) =>
        runLogged(ctx, "get_my_shifts", args, async () => {
          requireScope(ctx, "schedule:own");
          return listShifts(
            auth.companyId,
            tz,
            args,
            { userId: auth.userId, publishedOnly: true },
            { labor: laborOption },
          );
        }),
    );
    server.registerTool(
      "get_my_availability",
      {
        title: "My unavailable times",
        description: "The times you've said you can't work: one-off dates and every-week days.",
        inputSchema: z.object({}),
        annotations: readOnly,
      },
      async () =>
        runLogged(ctx, "get_my_availability", {}, async () => {
          requireScope(ctx, "schedule:own");
          return { timezone: tz, entries: await availabilityFor([auth.userId]) };
        }),
    );
  }

  if ((has("schedule:own") || has("swaps:write")) && company.shiftSwapEnabled) {
    server.registerTool(
      "get_swap_board",
      {
        title: "Shift swap board",
        description:
          "Your shifts you can offer, your open offers, and shifts you can ask for. Managers who can approve swaps also see requests waiting for approval. Use the shiftId, offerId and claimId values with the swap tools.",
        inputSchema: z.object({}),
        annotations: readOnly,
      },
      async () =>
        runLogged(ctx, "get_swap_board", {}, async () => {
          if (!auth.scopes.includes("schedule:own") && !auth.scopes.includes("swaps:write")) {
            throw new AgentDenied("This connection can't read the swap board.");
          }
          return swapBoard(auth.userId, auth.companyId);
        }),
    );
  }

  if (has("schedule:all")) {
    server.registerTool(
      "list_teams",
      {
        title: "Teams and jobs",
        description: "The company's teams and the jobs on each, with ids to use in get_schedule.",
        inputSchema: z.object({}),
        annotations: readOnly,
      },
      async () =>
        runLogged(ctx, "list_teams", {}, async () => {
          requireScope(ctx, "schedule:all");
          return { teams: await listTeams(auth.companyId) };
        }),
    );
    server.registerTool(
      "get_schedule",
      {
        title: "Schedule",
        description:
          "Every shift between two dates, including unpublished drafts and open (unassigned) shifts. Give teamId to see one team only. Each shift has its pay rate, regular and overtime hours and estimated cost, and labor has the totals by person and by job, as in the schedule page's labor summary.",
        inputSchema: z.object({ teamId: z.uuid().optional(), ...range }),
        annotations: readOnly,
      },
      async (args) =>
        runLogged(ctx, "get_schedule", args, async () => {
          requireScope(ctx, "schedule:all");
          return listShifts(
            auth.companyId,
            tz,
            args,
            { teamId: args.teamId, publishedOnly: false },
            { labor: laborOption },
          );
        }),
    );
    if (can(access, "employees", "view")) {
      server.registerTool(
        "list_employees",
        {
          title: "Employees",
          description: "Active employees with contact details, role, jobs and weekly hour limits.",
          inputSchema: z.object({}),
          annotations: readOnly,
        },
        async () =>
          runLogged(ctx, "list_employees", {}, async () => {
            requireScope(ctx, "schedule:all");
            requireRole(can(access, "employees", "view"), "Your role can't see the employee list.");
            return {
              employees: await listEmployees(auth.companyId, { includePay: can(access, "employees", "edit") }),
            };
          }),
      );
    }
    if (company.availabilityEnabled && can(access, "availability", "view")) {
      server.registerTool(
        "get_availability",
        {
          title: "Unavailable times",
          description: "When people have said they can't work. Give userId for one person, or leave it out for everyone.",
          inputSchema: z.object({ userId: z.uuid().optional() }),
          annotations: readOnly,
        },
        async (args) =>
          runLogged(ctx, "get_availability", args, async () => {
            requireScope(ctx, "schedule:all");
            requireRole(can(access, "availability", "view"), "Your role can't see other people's availability.");
            const members = await companyMemberIds(auth.companyId);
            if (args.userId && !members.has(args.userId)) {
              throw new ActionError("That person isn't in this company.");
            }
            return {
              timezone: tz,
              entries: await availabilityFor(args.userId ? [args.userId] : [...members]),
            };
          }),
      );
    }
  }

  if (has("availability:write")) {
    server.registerTool(
      "add_unavailability",
      {
        title: "Add a time I can't work",
        description:
          "Saves a time you can't work, on one date or every week on a weekday (0 = Sunday … 6 = Saturday). Leave out start and end for the whole day. It takes effect right away; managers see it on the schedule.",
        inputSchema: z.object({
          date: dateKey.optional(),
          weekday: z.number().int().min(0).max(6).optional(),
          start: clockTime.optional(),
          end: clockTime.optional(),
        }),
        annotations: writes,
      },
      async (args) =>
        runLogged(ctx, "add_unavailability", args, async () => {
          requireScope(ctx, "availability:write");
          if ((args.date ? 1 : 0) + (args.weekday != null ? 1 : 0) !== 1) {
            throw new ActionError("Give either date or weekday, not both.");
          }
          const allDay = !args.start && !args.end;
          if (!allDay && (!args.start || !args.end)) throw new ActionError("Give both start and end, or neither.");
          const row = await createUnavailability(auth.userId, auth.userId, {
            kind: args.date ? "date" : "weekday",
            date: args.date ?? null,
            weekday: args.weekday ?? null,
            allDay,
            startMinutes: args.start ? minutesOf(args.start) : null,
            endMinutes: args.end ? minutesOf(args.end) : null,
          });
          return { saved: true, entryId: row.id };
        }),
    );
    server.registerTool(
      "remove_unavailability",
      {
        title: "Remove a time I can't work",
        description: "Deletes one of your unavailable times. Get the entryId from get_my_availability.",
        inputSchema: z.object({ entryId: z.uuid() }),
        annotations: { ...writes, destructiveHint: true },
      },
      async (args) =>
        runLogged(ctx, "remove_unavailability", args, async () => {
          requireScope(ctx, "availability:write");
          const entry = await prisma.unavailability.findUnique({
            where: { id: args.entryId },
            select: { userId: true },
          });
          if (!entry) throw new ActionError("That entry is no longer there.");
          if (entry.userId !== auth.userId) throw new AgentDenied("You can only remove your own unavailable times.");
          await deleteUnavailability(auth.userId, args.entryId);
          return { removed: true };
        }),
    );
    server.registerTool(
      "request_time_off",
      {
        title: "Take days off",
        description: `Marks you unavailable all day on every date from from to to (inclusive, at most ${MAX_RANGE_DAYS} days). It takes effect right away; there is no approval step. Tell your manager if shifts are already published on those days.`,
        inputSchema: z.object({ from: dateKey, to: dateKey }),
        annotations: writes,
      },
      async (args) =>
        runLogged(ctx, "request_time_off", args, async () => {
          requireScope(ctx, "availability:write");
          const { from, to } = resolveRange(args, tz);
          const added: string[] = [];
          const already: string[] = [];
          for (let day = from; day <= to; day = addDateKey(day, 1)) {
            try {
              await createUnavailability(
                auth.userId,
                auth.userId,
                { kind: "date", date: day, allDay: true },
                { revalidate: false },
              );
              added.push(day);
            } catch (error) {
              if (error instanceof ActionError && error.message.includes("already saved")) already.push(day);
              else throw error;
            }
          }
          await revalidateAvailabilityFor(auth.userId);
          const shifts = await listShifts(auth.companyId, tz, { from, to }, { userId: auth.userId, publishedOnly: true });
          return {
            daysAdded: added,
            alreadyMarked: already,
            publishedShiftsOnThoseDays: shifts.shifts,
          };
        }),
    );
  }

  if (has("swaps:write")) {
    const swapTool = (
      name: string,
      title: string,
      description: string,
      idName: "shiftId" | "offerId" | "claimId",
      run: (actorId: string, companyId: string, id: string) => Promise<void>,
      done: string,
    ) =>
      server.registerTool(
        name,
        {
          title,
          description,
          inputSchema: z.object({ [idName]: z.uuid() }) as z.ZodObject<Record<string, z.ZodUUID>>,
          annotations: writes,
        },
        async (args: Record<string, string>) =>
          runLogged(ctx, name, args, async () => {
            requireScope(ctx, "swaps:write");
            await run(auth.userId, auth.companyId, args[idName] ?? "");
            return { done };
          }),
      );

    swapTool(
      "offer_shift",
      "Offer my shift",
      "Puts one of your published future shifts on the swap board so a coworker can ask for it. A manager still approves who gets it.",
      "shiftId",
      offerShift,
      "Your shift is on the swap board.",
    );
    swapTool(
      "claim_shift",
      "Ask for a shift",
      "Asks for an offered or open shift from get_swap_board. A manager approves the request.",
      "shiftId",
      claimShift,
      "You asked for the shift. A manager will approve or deny it.",
    );
    swapTool(
      "withdraw_offer",
      "Take back my offer",
      "Removes your shift from the swap board. Pending requests for it are cancelled.",
      "offerId",
      withdrawOffer,
      "Your offer was withdrawn.",
    );
    if (can(access, "shiftSwap", "edit")) {
      swapTool(
        "approve_swap",
        "Approve a swap request",
        "Gives the shift to the person who asked for it. Other requests for that shift are denied.",
        "claimId",
        approveClaim,
        "Approved. The shift was reassigned.",
      );
      swapTool(
        "deny_swap",
        "Deny a swap request",
        "Turns down one request for a shift.",
        "claimId",
        denyClaim,
        "The request was denied.",
      );
      swapTool(
        "cancel_offer",
        "Cancel someone's offer",
        "Takes a coworker's offer off the swap board. Pending requests for it are cancelled.",
        "offerId",
        cancelOffer,
        "The offer was cancelled.",
      );
    }
  }
}
