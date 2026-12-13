/**
 * Optional Sentry error reporting, enabled only when SENTRY_DSN is set. Resumes and candidate identities are
 * sensitive: send stack traces only, with no user identity or IP, cookies, request bodies, query strings or
 * headers beyond a short allowlist.
 */
import type { ErrorEvent } from "@sentry/nextjs";

import { config } from "@/lib/config";

const HEADER_ALLOWLIST = ["user-agent", "content-type", "content-length"];

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  delete event.user;
  if (event.request) {
    const { method, url, headers } = event.request;
    event.request = {
      method,
      url: url?.split("?")[0],
      headers: Object.fromEntries(Object.entries(headers ?? {}).filter(([k]) => HEADER_ALLOWLIST.includes(k.toLowerCase()))),
    };
  }
  delete event.extra;
  for (const crumb of event.breadcrumbs ?? []) {
    if (crumb.data?.url) crumb.data.url = String(crumb.data.url).split("?")[0];
  }
  return event;
}

export function sentryOptions() {
  if (!config.sentryDsn) return null;
  return {
    dsn: config.sentryDsn,
    environment: config.sentryEnvironment,
    release: config.sentryRelease || undefined,
    tracesSampleRate: config.sentryTracesSampleRate,
    sendDefaultPii: false,
    includeLocalVariables: false,
    beforeSend: scrubEvent,
  };
}

export async function initSentry(): Promise<boolean> {
  const options = sentryOptions();
  if (!options) return false;
  const Sentry = await import("@sentry/nextjs");
  Sentry.init(options);
  return true;
}
