/**
 * The public base URL of this app, for links in email, text messages and
 * calendar feeds.
 *
 * 1. AUTH_URL when set (set it in Production to your real domain).
 * 2. On Vercel production, the project's production domain.
 * 3. On other Vercel deployments (previews), that deployment's own URL.
 * 4. Local development.
 */
export function appBaseUrl() {
  const configured = process.env.AUTH_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}
