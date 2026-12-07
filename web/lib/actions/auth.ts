"use server";

import { appBaseUrl } from "@/lib/app-url";
import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import { AuthError, CredentialsSignin } from "next-auth";
import { redirect } from "next/navigation";
import { loginLimitKeys, signIn, signOut } from "@/auth";
import { prisma } from "@/lib/db";
import { readPhone } from "@/lib/phone";
import { signupEnabled } from "@/lib/signup";
import { consumeEmailToken, issueEmailToken } from "@/lib/tokens";
import { notifyAccountExists, notifyActivation, notifyPasswordReset } from "@/lib/notifications";
import { ActionError, requireSession } from "@/lib/permissions";
import { isRateLimited, takeRateLimit } from "@/lib/rate-limit";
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
  if (!(await takeRateLimit(signupKey, 5))) {
    return { error: AUTH_RATE_LIMIT_MESSAGE };
  }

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
  const code = String(formData.get("code") ?? "").trim();
  // Attempts are counted inside the credentials provider (auth.ts), so a
  // direct POST to /api/auth/callback/credentials is limited the same way.
  // This check only gives a clearer message.
  for (const item of loginLimitKeys(await clientIp(), email)) {
    if (await isRateLimited(item.key, item.limit)) return { error: AUTH_RATE_LIMIT_MESSAGE };
  }
  try {
    await signIn("credentials", {
      email,
      password,
      ...(code ? { code } : {}),
      redirect: false,
      redirectTo: "/app",
    });
  } catch (error) {
    if (error instanceof CredentialsSignin) {
      if (error.code === "second_factor_required") return { needsCode: true as const };
      if (error.code === "too_many_attempts") return { error: AUTH_RATE_LIMIT_MESSAGE };
      return { error: code ? "That code didn't work. Check your authenticator app and try again." : LOGIN_FAIL_MESSAGE, needsCode: code ? (true as const) : undefined };
    }
    if (error instanceof AuthError) return { error: LOGIN_FAIL_MESSAGE };
    throw error;
  }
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

  const passwordHash = await bcrypt.hash(password, 12);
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
  if (!(await takeRateLimit(resetKey, 5))) {
    return { error: AUTH_RATE_LIMIT_MESSAGE };
  }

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
  const passwordHash = await bcrypt.hash(password, 12);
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
  const user = await requireSession({ allowWithoutSecondFactor: true });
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

  const passwordHash = await bcrypt.hash(password, 12);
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
