import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function newIcalToken() {
  return randomBytes(24).toString("base64url");
}

export function hashIcalToken(token: string) {
  return `sha256:${createHash("sha256").update(token).digest("hex")}`;
}

export function icalTokenMatches(token: string, stored: string) {
  if (!stored.startsWith("sha256:")) return false;
  const given = Buffer.from(hashIcalToken(token));
  const expected = Buffer.from(stored);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
