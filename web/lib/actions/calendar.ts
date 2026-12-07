"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { appBaseUrl } from "@/lib/app-url";
import { ActionError, requireSession } from "@/lib/permissions";
import { recordAudit } from "@/lib/audit";
import { hashIcalToken, newIcalToken } from "@/lib/ical-token";

/**
 * Makes a new private calendar link. Only its hash is stored, so the link is
 * shown once; any older link stops working.
 */
export async function createCalendarLinkAction(): Promise<{ url?: string; error?: string }> {
  try {
    const actor = await requireSession();
    const token = newIcalToken();
    await prisma.user.update({
      where: { id: actor.id },
      data: { icalToken: hashIcalToken(token), icalTokenCreatedAt: new Date() },
    });
    await recordAudit({ actorId: actor.id, targetUserId: actor.id, action: "calendar_link.created" });
    revalidatePath("/account");
    return { url: `${appBaseUrl()}/api/ical/${actor.id}?token=${token}` };
  } catch (error) {
    if (error instanceof ActionError) return { error: error.message };
    console.error(error);
    return { error: "Could not make a calendar link." };
  }
}
