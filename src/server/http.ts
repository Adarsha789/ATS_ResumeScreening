/** Helpers for route handlers (plain Request objects, so they can be tested without Next's request context). */
import type { User } from "@/db/schema";
import { config } from "@/lib/config";

import { cookieValue, SESSION_COOKIE, sessionFromToken } from "./accounts";
import { BadRequest, Forbidden, NotFound } from "./ats";

export async function routeUser(req: Request): Promise<User | null> {
  return (await sessionFromToken(cookieValue(req.headers.get("cookie"), SESSION_COOKIE)))?.user ?? null;
}

/**
 * Reject cross-site form posts: the Origin header (sent by browsers on POST) must be this site, as for server
 * actions. Session cookies are SameSite=Lax as well.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") !== "cross-site";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    const o = new URL(origin);
    return o.origin === new URL(config.siteUrl).origin || o.host === host;
  } catch {
    return false;
  }
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export function redirectTo(path: string, messages: { level: string; text: string }[] = []): Response {
  const headers = new Headers({ Location: path });
  if (messages.length) {
    const value = Buffer.from(JSON.stringify(messages)).toString("base64url");
    headers.append("Set-Cookie", `flash=${value}; Path=/; Max-Age=120; SameSite=Lax${config.secureCookies ? "; Secure" : ""}`);
  }
  return new Response(null, { status: 303, headers });
}

const loginRedirect = (req: Request) => {
  const url = new URL(req.url);
  return redirectTo(`/accounts/login/?next=${encodeURIComponent(url.pathname + url.search)}`);
};

/** Run a handler for a signed-in user; map access errors to responses. */
export function handler(fn: (req: Request, user: User, params: Record<string, string>) => Promise<Response>, {
  post = false } = {}) {
  return async (req: Request, ctx: { params: Promise<Record<string, string>> }) => {
    if (post && !sameOrigin(req)) return new Response("Forbidden (cross-site request)", { status: 403 });
    const user = await routeUser(req);
    if (!user) return post ? new Response("Not signed in", { status: 401 }) : loginRedirect(req);
    try {
      return await fn(req, user, await ctx.params);
    } catch (err) {
      if (err instanceof NotFound) return new Response("Not found", { status: 404 });
      if (err instanceof Forbidden) return new Response(err.message || "Forbidden", { status: 403 });
      if (err instanceof BadRequest) return json({ ok: false, error: err.message }, 400);
      throw err;
    }
  };
}
