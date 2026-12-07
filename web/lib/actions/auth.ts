"use server";

import { appBaseUrl } from "@/lib/app-url";
import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn, signOut } from "@/auth";
import { prisma } from "@/lib/db";
import { readPhone } from "@/lib/phone";
import { signupEnabled } from "@/lib/signup";
import { consumeEmailToken, issueEmailToken } from "@/lib/tokens";
import { notifyAccountExists, notifyActivation, notifyPasswordReset } from "@/lib/notifications";
import { ActionError, requireSession } from "@/lib/permissions";
import { hitRateLimit, isRateLimited, resetRateLimit } from "@/lib/rate-limit";
import { safeCallbackPath } from "@/lib/safe-redirect";

const MIN_PASSWORD_LENGTH = 8;
const AUTH_RATE_LIMIT_MESSAGE = "Too many attempts. Try again in a few minutes.";
const LOGIN_FAIL_MESSAGE =
  "Incorrect email or password, or the account is not activated.";

function appUrl() {
  return appBaseUrl();
}

function passwordTooShort(password: string) {
  return password.length < MIN_PASSWORD_LENGTH
    ? `Your password must be at least ${MIN_PASSWORD_LENGTH} characters long.`
    : null;
}

async function clientIp() {
  const h = await headers();
  const forwarded = h
    .get("x-forwarded-for")
    ?.split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return forwarded?.at(-1) || h.get("x-real-ip") || "unknown";
}

export async function signupAction(formData: FormData) {
  if (!signupEnabled()) return { error: "Sign up is not available." };
  const ip = await clientIp();
  const signupKey = `signup:${ip}`;
  if (await isRateLimited(signupKey, 5)) {
    return { error: AUTH_RATE_LIMIT_MESSAGE };
  }
  await hitRateLimit(signupKey);

  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!email) {
    return { error: "Email is required." };
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    await notifyAccountExists(email);
    return { ok: true as const };
  }

  const user = await prisma.user.create({
    data: { email, name },
  });
  const token = await issueEmailToken({
    userId: user.id,
    email,
    type: "activate",
  });
  await notifyActivation(email, name, `${appUrl()}/activate/${token}`);
  return { ok: true as const };
}

export async function loginAction(formData: FormData) {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");
  const ip = await clientIp();
  const loginKey = `login:${ip}:${email}`;
  const loginEmailKey = `login-email:${email}`;
  if ((await isRateLimited(loginKey, 5)) || (await isRateLimited(loginEmailKey, 10))) {
    return { error: AUTH_RATE_LIMIT_MESSAGE };
  }
  try {
    const result = await signIn("credentials", {
      email,
      password,
      redirect: false,
      redirectTo: "/app",
    });
    const failed =
      result &&
      typeof result === "object" &&
      "error" in result &&
      Boolean((result as { error?: string }).error);
    if (failed) {
      await hitRateLimit(loginKey);
      await hitRateLimit(loginEmailKey);
      return { error: LOGIN_FAIL_MESSAGE };
    }
  } catch (error) {
    if (error instanceof AuthError) {
      await hitRateLimit(loginKey);
      await hitRateLimit(loginEmailKey);
      return { error: LOGIN_FAIL_MESSAGE };
    }
    throw error;
  }
  await resetRateLimit(loginKey);
  await resetRateLimit(loginEmailKey);
  const account = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { mustChangePassword: true },
  });
  redirect(
    account?.mustChangePassword
      ? "/account/password"
      : (safeCallbackPath(formData.get("callbackUrl")) ?? "/app"),
  );
}

export async function logoutAction() {
  await signOut({ redirectTo: "/" });
}

export async function activateAction(token: string, formData: FormData) {
  const password = String(formData.get("password") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const phone = readPhone(String(formData.get("phoneNumber") ?? ""));
  if (phone.error) return { error: phone.error };
  const phoneNumber = phone.value;
  const tos = String(formData.get("tos") ?? "");

  const short = passwordTooShort(password);
  if (short) return { error: short };
  if (!tos) {
    return { error: "You must agree to the terms and conditions." };
  }

  const row = await consumeEmailToken(token, "activate");
  if (!row) {
    return { error: "This activation link is invalid or expired." };
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.update({
    where: { id: row.userId },
    data: {
      email: row.email,
      name,
      phoneNumber,
      confirmedAndActive: true,
      passwordHash,
      mustChangePassword: false,
    },
  });

  const directoryCount = await prisma.directory.count({ where: { userId: row.userId } });
  const workerCount = await prisma.worker.count({ where: { userId: row.userId } });
  const user = await prisma.user.findUnique({ where: { id: row.userId } });

  await signIn("credentials", {
    email: row.email,
    password,
    redirectTo:
      directoryCount > 0 || user?.support
        ? "/app"
        : workerCount > 0
          ? "/account"
          : "/new-company",
  });
}

export async function requestPasswordResetAction(formData: FormData) {
  const ip = await clientIp();
  const resetKey = `reset:${ip}`;
  if (await isRateLimited(resetKey, 5)) {
    return { error: AUTH_RATE_LIMIT_MESSAGE };
  }
  await hitRateLimit(resetKey);

  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!email) return { error: "Email is required." };

  const user = await prisma.user.findUnique({ where: { email } });
  if (user) {
    const token = await issueEmailToken({
      userId: user.id,
      email,
      type: "reset",
    });
    await notifyPasswordReset(email, `${appUrl()}/reset/${token}`);
  }
  return { ok: true as const };
}

export async function confirmPasswordResetAction(token: string, formData: FormData) {
  const password = String(formData.get("password") ?? "");
  const short = passwordTooShort(password);
  if (short) return { error: short };
  const row = await consumeEmailToken(token, "reset");
  if (!row) {
    return { error: "This reset link is invalid or expired." };
  }
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.update({
    where: { id: row.userId },
    data: {
      passwordHash,
      confirmedAndActive: true,
      mustChangePassword: false,
      sessionVersion: { increment: 1 },
    },
  });
  await signIn("credentials", {
    email: row.user.email,
    password,
    redirectTo: "/app",
  });
}

export async function updateAccountAction(formData: FormData) {
  const user = await requireSession();
  const phone = readPhone(String(formData.get("phoneNumber") ?? ""));
  if (phone.error) return { error: phone.error };
  const photoUrl = String(formData.get("photoUrl") ?? "").trim();

  try {
    await prisma.user.update({
      where: { id: user.id },
      data: { phoneNumber: phone.value, photoUrl },
    });
    return { ok: true as const };
  } catch (error) {
    if (error instanceof ActionError) return { error: error.message };
    return { error: "Could not update account." };
  }
}

export async function updatePasswordAction(formData: FormData) {
  const user = await requireSession();
  const currentPassword = String(formData.get("currentPassword") ?? "");
  const password = String(formData.get("password") ?? "");
  const short = passwordTooShort(password);
  if (short) return { error: short };

  const existing = await prisma.user.findUnique({
    where: { id: user.id },
    select: { passwordHash: true, email: true, mustChangePassword: true },
  });
  if (!existing?.passwordHash) {
    return { error: "Current password is incorrect." };
  }
  const matches = await bcrypt.compare(currentPassword, existing.passwordHash);
  if (!matches) {
    return { error: "Current password is incorrect." };
  }
  if (existing.mustChangePassword && (await bcrypt.compare(password, existing.passwordHash))) {
    return { error: "Choose a different password than the temporary one." };
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash,
      mustChangePassword: false,
      sessionVersion: { increment: 1 },
    },
  });
  await signIn("credentials", {
    email: existing.email,
    password,
    redirect: false,
  });
  return { ok: true as const };
}
