/** A same-site path to return to after sign-in, or null if it isn't one. */
export function safeCallbackPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 4000) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  if (/[\u0000-\u001f]/.test(value)) return null;
  try {
    const url = new URL(value, "http://local.invalid");
    if (url.origin !== "http://local.invalid") return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}
