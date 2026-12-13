import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { initDb } = await import("@/db");
  const { config } = await import("@/lib/config");
  // PGlite (local development) migrates itself; Postgres is migrated by `npm run migrate` before start.
  await initDb({ migrate: config.databaseUrl.startsWith("pglite:") });
  const { initSentry } = await import("@/server/sentry");
  await initSentry();
}

export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (!process.env.SENTRY_DSN || process.env.NEXT_RUNTIME !== "nodejs") return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.captureRequestError(...args);
};
