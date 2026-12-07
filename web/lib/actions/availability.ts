"use server";

import { ActionError, requireSession } from "@/lib/permissions";
import { createUnavailability, deleteUnavailability } from "@/lib/services/availability";

function minutesField(value: FormDataEntryValue | null) {
  if (value == null || value === "") return null;
  return Number(value);
}

export async function createUnavailabilityAction(targetUserId: string, formData: FormData) {
  try {
    const actor = await requireSession();
    await createUnavailability(actor.id, targetUserId, {
      kind: String(formData.get("kind") ?? ""),
      date: String(formData.get("date") ?? ""),
      weekday: minutesField(formData.get("weekday")),
      allDay: String(formData.get("allDay") ?? "") === "true",
      startMinutes: minutesField(formData.get("startMinutes")),
      endMinutes: minutesField(formData.get("endMinutes")),
    });
    return {};
  } catch (error) {
    if (error instanceof ActionError) return { error: error.message };
    throw error;
  }
}

export async function deleteUnavailabilityAction(entryId: string) {
  try {
    const actor = await requireSession();
    await deleteUnavailability(actor.id, entryId);
    return {};
  } catch (error) {
    if (error instanceof ActionError) return { error: error.message };
    throw error;
  }
}
