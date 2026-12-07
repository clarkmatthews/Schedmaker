/**
 * The caller's address for rate limits: the last X-Forwarded-For hop, which
 * the platform's proxy appends, rather than the first value a caller can forge.
 */
export function clientIpFrom(headers: Headers | null | undefined) {
  const forwarded = headers
    ?.get("x-forwarded-for")
    ?.split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return forwarded?.at(-1) || headers?.get("x-real-ip") || "unknown";
}
