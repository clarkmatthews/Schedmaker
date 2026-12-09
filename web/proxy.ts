import { NextResponse } from "next/server";
import { auth } from "@/auth";

// A fresh nonce on every page request lets Next.js's own inline scripts run
// while any other inline script (for example one injected through a bug) is blocked.
function contentSecurityPolicy(nonce: string) {
  const dev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // React style attributes and next/font need inline styles; styles can't run code.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    // The push-notification service worker and the home-screen manifest.
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

function needsSignIn(pathname: string) {
  return (
    pathname.startsWith("/app") ||
    pathname.startsWith("/account") ||
    pathname.startsWith("/new-company") ||
    pathname.startsWith("/oauth/authorize")
  );
}

export const proxy = auth((req) => {
  const { pathname } = req.nextUrl;

  if (needsSignIn(pathname) && !req.auth?.user?.id) {
    const login = new URL("/", req.nextUrl);
    login.searchParams.set("callbackUrl", `${pathname}${req.nextUrl.search}`);
    return Response.redirect(login);
  }

  if (
    req.auth?.user?.mustChangePassword &&
    needsSignIn(pathname) &&
    pathname !== "/account/password"
  ) {
    return Response.redirect(new URL("/account/password", req.nextUrl));
  }

  // Support accounts can reach every company, so they must use two-step sign-in.
  if (
    req.auth?.user?.support &&
    !req.auth.user.totpEnabled &&
    !req.auth.user.mustChangePassword &&
    needsSignIn(pathname) &&
    pathname !== "/account"
  ) {
    return Response.redirect(new URL("/account#two-step", req.nextUrl));
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy(nonce);
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
});

export const config = {
  // Every page, but not API routes, build assets or the favicon.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|icon-).*)"],
};
