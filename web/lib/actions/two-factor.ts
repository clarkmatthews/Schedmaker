"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { ActionError, requireSession } from "@/lib/permissions";
import { recordAudit } from "@/lib/audit";
import { decryptSecret, encryptSecret } from "@/lib/secrets";
import { checkSecondFactor } from "@/lib/two-factor";
import { hashRecoveryCode, newRecoveryCodes, newTotpSecret, otpauthUri, verifyTotp } from "@/lib/totp";

type Result<T = object> = ({ ok: true } & T) | { error: string };

function fail(error: unknown, fallback: string): { error: string } {
  if (error instanceof ActionError) return { error: error.message };
  console.error(error);
  return { error: fallback };
}

/** Step 1: a new secret to add to an authenticator app. Not active until confirmed. */
export async function startTwoFactorAction(): Promise<Result<{ secret: string; uri: string }>> {
  try {
    const actor = await requireSession({ allowWithoutSecondFactor: true });
    const user = await prisma.user.findUnique({
      where: { id: actor.id },
      select: { email: true, totpEnabledAt: true },
    });
    if (!user) throw new ActionError("You must be signed in.");
    if (user.totpEnabledAt) throw new ActionError("Two-step sign-in is already on.");
    const secret = newTotpSecret();
    await prisma.user.update({
      where: { id: actor.id },
      data: { totpPendingSecret: encryptSecret(secret) },
    });
    return { ok: true, secret, uri: otpauthUri(secret, user.email) };
  } catch (error) {
    return fail(error, "Could not start two-step sign-in.");
  }
}

/** Step 2: the first code from the app turns it on and returns recovery codes (shown once). */
export async function confirmTwoFactorAction(code: string): Promise<Result<{ recoveryCodes: string[] }>> {
  try {
    const actor = await requireSession({ allowWithoutSecondFactor: true });
    const user = await prisma.user.findUnique({
      where: { id: actor.id },
      select: { totpPendingSecret: true, totpEnabledAt: true },
    });
    if (!user?.totpPendingSecret) throw new ActionError("Start again: no setup is in progress.");
    if (user.totpEnabledAt) throw new ActionError("Two-step sign-in is already on.");
    const step = verifyTotp(decryptSecret(user.totpPendingSecret), code, null);
    if (step == null) throw new ActionError("That code didn't match. Check the time on your phone and try again.");
    const recoveryCodes = newRecoveryCodes();
    await prisma.user.update({
      where: { id: actor.id },
      data: {
        totpSecret: user.totpPendingSecret,
        totpPendingSecret: null,
        totpEnabledAt: new Date(),
        totpLastStep: step,
        totpRecoveryCodes: recoveryCodes.map(hashRecoveryCode),
      },
    });
    await recordAudit({ actorId: actor.id, targetUserId: actor.id, action: "two_factor.enabled" });
    revalidatePath("/account");
    return { ok: true, recoveryCodes };
  } catch (error) {
    return fail(error, "Could not turn on two-step sign-in.");
  }
}

async function assertPasswordAndCode(userId: string, password: string, code: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      passwordHash: true,
      totpSecret: true,
      totpLastStep: true,
      totpRecoveryCodes: true,
      totpEnabledAt: true,
      support: true,
    },
  });
  if (!user?.totpEnabledAt) throw new ActionError("Two-step sign-in is not on.");
  if (!user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new ActionError("Your password is not correct.");
  }
  if (!(await checkSecondFactor(user, code))) throw new ActionError("That code didn't work.");
  return user;
}

export async function disableTwoFactorAction(password: string, code: string): Promise<Result> {
  try {
    const actor = await requireSession({ allowWithoutSecondFactor: true });
    const user = await assertPasswordAndCode(actor.id, password, code);
    if (user.support) throw new ActionError("Support accounts must keep two-step sign-in on.");
    await prisma.user.update({
      where: { id: actor.id },
      data: {
        totpSecret: null,
        totpPendingSecret: null,
        totpEnabledAt: null,
        totpLastStep: null,
        totpRecoveryCodes: [],
      },
    });
    await recordAudit({ actorId: actor.id, targetUserId: actor.id, action: "two_factor.disabled" });
    revalidatePath("/account");
    return { ok: true };
  } catch (error) {
    return fail(error, "Could not turn off two-step sign-in.");
  }
}

export async function newRecoveryCodesAction(password: string, code: string): Promise<Result<{ recoveryCodes: string[] }>> {
  try {
    const actor = await requireSession({ allowWithoutSecondFactor: true });
    await assertPasswordAndCode(actor.id, password, code);
    const recoveryCodes = newRecoveryCodes();
    await prisma.user.update({
      where: { id: actor.id },
      data: { totpRecoveryCodes: recoveryCodes.map(hashRecoveryCode) },
    });
    await recordAudit({ actorId: actor.id, targetUserId: actor.id, action: "two_factor.recovery_codes_replaced" });
    return { ok: true, recoveryCodes };
  } catch (error) {
    return fail(error, "Could not make new recovery codes.");
  }
}
