import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { clientIpFrom } from "@/lib/client-ip";
import { isRateLimited, hitRateLimit, resetRateLimit } from "@/lib/rate-limit";
import { checkSecondFactor } from "@/lib/two-factor";

/** The password was right but this account needs its authenticator code. */
class SecondFactorRequired extends CredentialsSignin {
  code = "second_factor_required";
}

/** Too many failed attempts: refused before checking the password. */
class TooManyAttempts extends CredentialsSignin {
  code = "too_many_attempts";
}

/** Rate-limit keys for one sign-in attempt. Shared with loginAction. */
export function loginLimitKeys(ip: string, email: string) {
  return [
    { key: `login:${ip}:${email}`, limit: 5 },
    { key: `login-email:${email}`, limit: 10 },
    { key: `login-ip:${ip}`, limit: 30 },
  ];
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt", maxAge: 60 * 60 * 12 },
  pages: {
    signIn: "/",
  },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        remember: { label: "Remember me", type: "text" },
        code: { label: "Authenticator code", type: "text" },
      },
      // Every sign-in path (the login form and a direct POST to
      // /api/auth/callback/credentials) comes through here, so the limits live here.
      authorize: async (credentials, request) => {
        const email = String(credentials.email ?? "")
          .trim()
          .toLowerCase();
        const password = String(credentials.password ?? "");
        const code = String(credentials.code ?? "").trim();
        if (!email || !password) return null;

        const limits = loginLimitKeys(clientIpFrom(request?.headers), email);
        for (const item of limits) {
          if (await isRateLimited(item.key, item.limit)) throw new TooManyAttempts();
        }
        const fail = async () => {
          for (const item of limits) await hitRateLimit(item.key);
          return null;
        };

        try {
          const user = await prisma.user.findFirst({
            where: { email: { equals: email, mode: "insensitive" } },
          });
          if (!user || !user.confirmedAndActive || !user.passwordHash) {
            return fail();
          }

          const ok = await bcrypt.compare(password, user.passwordHash);
          if (!ok) return fail();

          if (user.totpEnabledAt) {
            if (!code) throw new SecondFactorRequired();
            if (!(await checkSecondFactor(user, code))) return fail();
          }
          for (const item of limits) await resetRateLimit(item.key);

          return {
            id: user.id,
            email: user.email,
            name: user.name,
            support: user.support,
            sessionVersion: Number(user.sessionVersion ?? 0),
            mustChangePassword: user.mustChangePassword,
            totpEnabled: Boolean(user.totpEnabledAt),
          };
        } catch (error) {
          if (error instanceof CredentialsSignin) throw error;
          console.error("[auth] authorize failed", error);
          return null;
        }
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id!;
        token.support = Boolean(user.support);
        token.sessionVersion = Number(user.sessionVersion ?? 0);
        token.mustChangePassword = Boolean(user.mustChangePassword);
        token.totpEnabled = Boolean(user.totpEnabled);
        token.name = user.name;
        token.email = user.email;
        return token;
      }

      const id = String(token.id ?? "");
      if (!id) return token;

      try {
        const dbUser = await prisma.user.findUnique({
          where: { id },
          select: {
            support: true,
            confirmedAndActive: true,
            sessionVersion: true,
            mustChangePassword: true,
            totpEnabledAt: true,
            name: true,
            email: true,
          },
        });
        if (!dbUser?.confirmedAndActive) {
          return null;
        }
        if (Number(dbUser.sessionVersion ?? 0) !== Number(token.sessionVersion ?? 0)) {
          return null;
        }
        token.support = dbUser.support;
        token.mustChangePassword = dbUser.mustChangePassword;
        token.totpEnabled = Boolean(dbUser.totpEnabledAt);
        token.name = dbUser.name;
        token.email = dbUser.email;
        return token;
      } catch {
        return null;
      }
    },
    session({ session, token }) {
      if (!token?.id) {
        session.user.id = "";
        session.user.support = false;
        session.user.mustChangePassword = false;
        session.user.totpEnabled = false;
        return session;
      }
      session.user.id = String(token.id);
      session.user.support = Boolean(token.support);
      session.user.mustChangePassword = Boolean(token.mustChangePassword);
      session.user.totpEnabled = Boolean(token.totpEnabled);
      session.user.name = typeof token.name === "string" ? token.name : "";
      session.user.email = typeof token.email === "string" ? token.email : "";
      return session;
    },
  },
});
