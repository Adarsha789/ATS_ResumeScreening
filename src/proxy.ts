/**
 * Runs before every page request:
 * - adds trailing slashes (URLs are /jobs/, /app/jobs/1/, ...);
 * - serves the admin under ADMIN_URL (the internal /x-admin path is not reachable directly);
 * - sets a per-request CSP nonce;
 * - hands flash messages from their cookie to the page, once.
 */
import { type NextRequest, NextResponse } from "next/server";

import { config as settings } from "@/lib/config";

const INTERNAL_ADMIN = "/x-admin";
const FLASH_COOKIE = "flash";

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const last = pathname.split("/").pop() ?? "";
  if (!pathname.endsWith("/") && !last.includes(".") && pathname !== "/healthz") {
    const url = new URL(request.url);
    url.pathname = `${pathname}/`;
    return NextResponse.redirect(url, 308);
  }
  if (pathname === INTERNAL_ADMIN || pathname.startsWith(`${INTERNAL_ADMIN}/`)) {
    return new NextResponse("Not found", { status: 404 });
  }
  const adminPrefix = `/${settings.adminPath}/`;
  const rewriteTo = pathname.startsWith(adminPrefix) ? `${INTERNAL_ADMIN}/${pathname.slice(adminPrefix.length)}` : null;

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' ${dev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "img-src 'self' data: https:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join("; ");

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  headers.set("x-pathname", pathname + search);
  headers.delete("x-flash");
  const flash = request.method === "GET" ? request.cookies.get(FLASH_COOKIE)?.value : undefined;
  if (flash) headers.set("x-flash", flash);

  const response = rewriteTo
    ? NextResponse.rewrite(new URL(rewriteTo + search, request.url), { request: { headers } })
    : NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  if (flash) response.cookies.delete(FLASH_COOKIE);
  return response;
}

export const config = {
  matcher: [{
    // Not static files, and not the bulk upload (its large body would be buffered here).
    source: "/((?!_next/static|_next/image|img/|app/jobs/[0-9]+/upload).*)",
    missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }],
  }],
};
