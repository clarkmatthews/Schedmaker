import { after } from "next/server";
import { sendNotification } from "web-push";
import { prisma } from "@/lib/db";

// Web Push to phones and browsers that turned notifications on (see
// components/account/push-settings.tsx and public/sw.js). Needs
// NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY; without them nothing is
// sent. Never throws: a failed push must not break the action that caused it.

export type PushMessage = {
  title: string;
  body: string;
  /** Path to open when the notification is tapped, such as /app/companies/…/availability. */
  url?: string;
  /** Notifications with the same tag replace each other instead of piling up. */
  tag?: string;
};

export function pushConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function vapidDetails() {
  return {
    subject: process.env.VAPID_SUBJECT || "mailto:support@schedmaker.app",
    publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
    privateKey: process.env.VAPID_PRIVATE_KEY!,
  };
}

/**
 * Sends after the response has gone out, because push services can take
 * several seconds to answer. Outside a request it sends straight away.
 */
export async function pushToUsers(userIds: string[], message: PushMessage) {
  if (!pushConfigured() || userIds.length === 0) return;
  try {
    after(() => sendNow(userIds, message));
  } catch {
    await sendNow(userIds, message);
  }
}

async function sendNow(userIds: string[], message: PushMessage) {
  try {
    const subscriptions = await prisma.pushSubscription.findMany({
      where: { userId: { in: [...new Set(userIds)] } },
    });
    const payload = JSON.stringify({
      title: message.title,
      body: message.body,
      url: message.url ?? "/app",
      tag: message.tag,
    });
    const gone: string[] = [];
    const used: string[] = [];
    await Promise.all(
      subscriptions.map(async (row) => {
        try {
          await sendNotification(
            { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
            payload,
            { vapidDetails: vapidDetails(), TTL: 60 * 60 * 24, urgency: "normal" },
          );
          used.push(row.id);
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          // 404 and 410 mean the browser dropped this subscription for good.
          if (status === 404 || status === 410) gone.push(row.id);
          else console.error("[push] send failed", status ?? (error as Error).message);
        }
      }),
    );
    if (gone.length) await prisma.pushSubscription.deleteMany({ where: { id: { in: gone } } });
    if (used.length) {
      await prisma.pushSubscription.updateMany({
        where: { id: { in: used } },
        data: { lastUsedAt: new Date() },
      });
    }
  } catch (error) {
    console.error("[push] failed", error);
  }
}
