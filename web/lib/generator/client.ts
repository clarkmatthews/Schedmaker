import { createHash } from "node:crypto";
import { appBaseUrl } from "@/lib/app-url";
import { ActionError } from "@/lib/permissions";
import type { SolverInput } from "@/lib/generator/input";

export type SolverShift = {
  employeeId: string;
  jobId: string;
  dayIndex: number;
  startSlot: number;
  endSlot: number;
  shapeId: string | null;
  fixed: boolean;
};

export type SolverResult = {
  status: string;
  candidates?: number;
  buildMs?: number;
  solveMs?: number;
  objective?: number;
  shifts: SolverShift[];
  unfilled: { jobId: string; dayIndex: number; startSlot: number; endSlot: number }[];
  error?: string;
};

/**
 * The shared secret the Python function checks. SOLVER_SECRET when set;
 * otherwise derived from AUTH_SECRET, which both sides already have on Vercel.
 * `api/solve.py` computes the same value.
 */
function solverSecret() {
  const explicit = process.env.SOLVER_SECRET?.trim();
  if (explicit) return explicit;
  const auth = process.env.AUTH_SECRET;
  if (!auth) return null;
  return createHash("sha256").update(`schedmaker-solver:${auth}`).digest("hex");
}

function solverUrl() {
  const configured = process.env.SOLVER_URL?.trim();
  if (configured) return configured;
  return `${appBaseUrl()}/api/solve`;
}

export async function runSolver(input: SolverInput): Promise<SolverResult> {
  const secret = solverSecret();
  if (!secret) throw new ActionError("The schedule generator is not set up on this server (AUTH_SECRET is missing).");
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-solver-secret": secret,
  };
  // Preview deployments sit behind Vercel's login; this lets the app call itself.
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim();
  if (bypass) headers["x-vercel-protection-bypass"] = bypass;

  let response: Response;
  try {
    response = await fetch(solverUrl(), {
      method: "POST",
      headers,
      body: JSON.stringify(input),
      cache: "no-store",
      signal: AbortSignal.timeout(55_000),
    });
  } catch (error) {
    console.error("[generator] solver unreachable", error);
    throw new ActionError("The schedule generator could not be reached. Try again in a minute.");
  }
  const text = await response.text();
  let body: SolverResult | null = null;
  try {
    body = JSON.parse(text) as SolverResult;
  } catch {
    body = null;
  }
  if (!response.ok || !body) {
    console.error("[generator] solver error", response.status, text.slice(0, 500));
    if (response.status === 401 && !bypass && process.env.VERCEL_ENV === "preview") {
      throw new ActionError("This preview is protected. Turn on Protection Bypass for Automation in Vercel.");
    }
    throw new ActionError("The schedule generator failed. Try again, or contact support if it keeps happening.");
  }
  if (body.status === "TOO_LARGE") {
    throw new ActionError("This week has too many possible shifts to compare. Narrow the staffing needs or shift lengths.");
  }
  return { ...body, shifts: body.shifts ?? [], unfilled: body.unfilled ?? [] };
}
