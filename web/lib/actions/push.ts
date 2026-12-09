"use server";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/permissions";
import { pushConfigured, pushToUsers } from "@/lib/push";
import { takeRateLimit } from "@/lib/rate-limit";

// Saves or removes this browser's push subscription for the signed-in person.

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2000).startsWith("https://"),
  keys: z.object({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
});

const MAX_DEVICES = 10;

export async function savePushSubscriptionAction(raw: unknown, userAgent: string) {
  const user = await requireSession();
  if (!pushConfigured()) return { error: "Notifications aren't set up on this server yet." };
  if (!(await takeRateLimit(`push-save:${user.id}`, 30, 60 * 60 * 1000))) {
    return { error: "Too many tries. Try again later." };
  }
  const parsed = subscriptionSchema.safeParse(raw);
  if (!parsed.success) return { error: "This browser sent a subscription we can't use." };
  const { endpoint, keys } = parsed.data;
  const agent = userAgent.slice(0, 300);

  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { userId: user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent: agent },
    update: { userId: user.id, p256dh: keys.p256dh, auth: keys.auth, userAgent: agent },
  });
  // Keep the newest few devices per person.
  const stale = await prisma.pushSubscription.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    skip: MAX_DEVICES,
    select: { id: true },
  });
  if (stale.length) {
    await prisma.pushSubscription.deleteMany({ where: { id: { in: stale.map((row) => row.id) } } });
  }
  return { ok: true };
}

export async function removePushSubscriptionAction(endpoint: string) {
  const user = await requireSession();
  await prisma.pushSubscription.deleteMany({ where: { userId: user.id, endpoint } });
  return { ok: true };
}

export async function sendTestPushAction() {
  const user = await requireSession();
  if (!(await takeRateLimit(`push-test:${user.id}`, 5, 60 * 60 * 1000))) {
    return { error: "That's enough tests for now. Try again later." };
  }
  await pushToUsers([user.id], {
    title: "Schedmaker",
    body: "Notifications are on. You'll hear about new schedules, swaps and time off here.",
    url: "/account",
    tag: "test",
  });
  return { ok: true };
}
