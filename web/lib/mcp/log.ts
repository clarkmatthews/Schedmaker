import { prisma } from "@/lib/db";
import { ActionError, type CompanyAccess } from "@/lib/permissions";
import { hitRateLimit, isRateLimited } from "@/lib/rate-limit";
import type { AgentCompany } from "@/lib/oauth/access";
import type { AgentAuth } from "@/lib/oauth/tokens";

export const CALLS_PER_HOUR = 120;
const HOUR = 60 * 60 * 1000;

/** The connection, company and current role behind one MCP request. */
export type AgentContext = {
  auth: AgentAuth;
  company: AgentCompany;
  access: CompanyAccess;
};

/** Thrown when the agent's scopes or the person's role don't allow a call. */
export class AgentDenied extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentDenied";
  }
}

type ToolResult = {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

function oneLine(value: unknown) {
  if (value == null) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 240 ? `${flat.slice(0, 237)}…` : flat;
}

/**
 * Runs one tool call and records it in the AI agents activity log: a
 * "running" row first, then ok, denied or error with how long it took.
 */
export async function runLogged(
  ctx: AgentContext,
  tool: string,
  args: unknown,
  fn: () => Promise<unknown>,
): Promise<ToolResult> {
  const started = Date.now();
  const rateKey = `agent-calls:${ctx.auth.connectionId}`;
  const limited = await isRateLimited(rateKey, CALLS_PER_HOUR, HOUR);
  const log = await prisma.agentActionLog.create({
    data: {
      companyId: ctx.auth.companyId,
      connectionId: ctx.auth.connectionId,
      userId: ctx.auth.userId,
      clientName: ctx.auth.clientName,
      tool,
      summary: oneLine(args === undefined || (typeof args === "object" && args && !Object.keys(args).length) ? "" : args),
      status: limited ? "denied" : "running",
      message: limited ? `More than ${CALLS_PER_HOUR} calls in an hour.` : "",
      ...(limited ? { finishedAt: new Date(), durationMs: 0 } : {}),
    },
    select: { id: true },
  });
  const now = new Date();
  await prisma.agentConnection.update({
    where: { id: ctx.auth.connectionId },
    data: { lastUsedAt: now },
  });
  if (limited) {
    return {
      content: [{ type: "text", text: `Too many calls. This connection may make ${CALLS_PER_HOUR} calls an hour.` }],
      isError: true,
    };
  }
  await hitRateLimit(rateKey, HOUR);

  let status = "ok";
  let message = "";
  let result: ToolResult;
  try {
    const value = await fn();
    const structured =
      value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : { result: value ?? null };
    result = {
      content: [{ type: "text", text: JSON.stringify(structured, null, 2) }],
      structuredContent: structured,
    };
  } catch (error) {
    if (error instanceof AgentDenied) {
      status = "denied";
      message = error.message;
    } else if (error instanceof ActionError) {
      status = "error";
      message = error.message;
    } else {
      status = "error";
      message = "Something went wrong.";
      console.error(`MCP tool ${tool} failed`, error);
    }
    result = { content: [{ type: "text", text: message }], isError: true };
  }

  await prisma.agentActionLog.update({
    where: { id: log.id },
    data: {
      status,
      message: oneLine(message),
      finishedAt: new Date(),
      durationMs: Date.now() - started,
    },
  });
  return result;
}
