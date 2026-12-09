"use server";

import { ActionError, requireSession } from "@/lib/permissions";
import { userFacingMessage } from "@/lib/user-error";
import {
  approveTimeOff,
  cancelTimeOff,
  denyTimeOff,
  requestTimeOff,
} from "@/lib/services/time-off";

type Result = { error?: string; status?: string };

function minutes(value: FormDataEntryValue | null) {
  if (value == null || value === "") return null;
  return Number(value);
}

async function run(fn: (actorId: string) => Promise<{ status: string }>): Promise<Result> {
  try {
    const actor = await requireSession();
    const result = await fn(actor.id);
    return { status: result.status };
  } catch (error) {
    if (error instanceof ActionError) return { error: error.message };
    return { error: userFacingMessage(error) ?? "Something went wrong. Try again." };
  }
}

export async function requestTimeOffAction(companyId: string, formData: FormData) {
  return run((actorId) =>
    requestTimeOff(actorId, companyId, {
      from: String(formData.get("from") ?? ""),
      to: String(formData.get("to") ?? formData.get("from") ?? ""),
      allDay: String(formData.get("allDay") ?? "") === "true",
      startMinutes: minutes(formData.get("startMinutes")),
      endMinutes: minutes(formData.get("endMinutes")),
      note: String(formData.get("note") ?? ""),
    }),
  );
}

export async function approveTimeOffAction(requestId: string) {
  return run((actorId) => approveTimeOff(actorId, requestId));
}

export async function denyTimeOffAction(requestId: string, note: string) {
  return run((actorId) => denyTimeOff(actorId, requestId, note));
}

export async function cancelTimeOffAction(requestId: string) {
  return run((actorId) => cancelTimeOff(actorId, requestId));
}
