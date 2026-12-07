import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/secrets";
import { hashRecoveryCode, verifyTotp } from "@/lib/totp";

type SecondFactorUser = {
  id: string;
  totpSecret: string | null;
  totpLastStep: number | null;
  totpRecoveryCodes: string[];
};

/**
 * Checks an authenticator code or a recovery code. A code is accepted once:
 * the step is recorded, and a recovery code is removed after use.
 */
export async function checkSecondFactor(user: SecondFactorUser, code: string) {
  const digits = code.replace(/\s/g, "");
  if (/^\d{6}$/.test(digits)) {
    if (!user.totpSecret) return false;
    const step = verifyTotp(decryptSecret(user.totpSecret ?? ""), digits, user.totpLastStep);
    if (step == null) return false;
    // Only one sign-in may use this step, even if two arrive together.
    const claimed = await prisma.user.updateMany({
      where: {
        id: user.id,
        OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }],
      },
      data: { totpLastStep: step },
    });
    return claimed.count === 1;
  }

  const hashed = hashRecoveryCode(code);
  if (!user.totpRecoveryCodes.includes(hashed)) return false;
  const fresh = await prisma.user.findUnique({
    where: { id: user.id },
    select: { totpRecoveryCodes: true },
  });
  if (!fresh?.totpRecoveryCodes.includes(hashed)) return false;
  const claimed = await prisma.user.updateMany({
    where: { id: user.id, totpRecoveryCodes: { has: hashed } },
    data: { totpRecoveryCodes: fresh.totpRecoveryCodes.filter((item) => item !== hashed) },
  });
  return claimed.count === 1;
}
