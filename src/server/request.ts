/** Request context for pages and server actions (uses next/headers, so not imported by tests). */
import "server-only";

import { cookies, headers } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { cache } from "react";

import type { User } from "@/db/schema";
import { config } from "@/lib/config";

import { isCandidate, isRecruiter, SESSION_COOKIE, sessionFromToken, type SessionInfo } from "./accounts";
import { clientIp } from "./clientIp";

export const getSession = cache(async (): Promise<SessionInfo | null> =>
  sessionFromToken((await cookies()).get(SESSION_COOKIE)?.value));

export const currentUser = cache(async (): Promise<User | null> => (await getSession())?.user ?? null);

/** The current path and query, set by the proxy. */
export async function currentPath(): Promise<string> {
  return (await headers()).get("x-pathname") || "/";
}

export async function loginUrl(next?: string) {
  return `/accounts/login/?next=${encodeURIComponent(next ?? (await currentPath()))}`;
}

export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect(await loginUrl());
  return user;
}

export async function requireRecruiter(): Promise<User> {
  const user = await requireUser();
  if (!isRecruiter(user)) forbidden();
  return user;
}

export async function requireCandidate(): Promise<User> {
  const user = await requireUser();
  if (!isCandidate(user)) redirect("/app/");
  return user;
}

export async function requestIp(): Promise<string> {
  return clientIp(await headers());
}

/** A redirect target from ?next= that stays on this site. */
export function safeNext(next: FormDataEntryValue | string | null | undefined): string | null {
  const value = typeof next === "string" ? next : "";
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  try {
    const url = new URL(value, config.siteUrl);
    return url.origin === new URL(config.siteUrl).origin ? url.pathname + url.search : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Flash messages: shown once on the next page.
// ---------------------------------------------------------------------------

export type Level = "success" | "info" | "warning" | "error";
export interface Message { level: Level; text: string }
export const FLASH_COOKIE = "flash";

export const encodeFlash = (messages: Message[]) => Buffer.from(JSON.stringify(messages.slice(0, 8))).toString("base64url");

export function decodeFlash(value: string | null | undefined): Message[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    return Array.isArray(parsed) ? parsed.filter((m) => m && typeof m.text === "string").slice(0, 8) : [];
  } catch {
    return [];
  }
}

/** Queue a message for the next page (server actions only). */
export async function flash(level: Level, text: string) {
  const jar = await cookies();
  const messages = [...decodeFlash(jar.get(FLASH_COOKIE)?.value), { level, text }];
  jar.set(FLASH_COOKIE, encodeFlash(messages), { path: "/", sameSite: "lax", secure: config.secureCookies, maxAge: 120 });
}

/** Messages for this page: handed over by the proxy, or still in the cookie after a server action. */
export async function readFlash(): Promise<Message[]> {
  const fromProxy = (await headers()).get("x-flash");
  return decodeFlash(fromProxy ?? (await cookies()).get(FLASH_COOKIE)?.value);
}
