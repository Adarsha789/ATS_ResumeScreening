import { sql } from "drizzle-orm";

import { db } from "@/db";
import { config } from "@/lib/config";

import { redis } from "./redis";

type Check = "ok" | "error" | "skipped";

async function checkDb(): Promise<Check> {
  try {
    await db().execute(sql`select 1`);
    return "ok";
  } catch (err) {
    console.error("healthz: database check failed", err);
    return "error";
  }
}

/** Round-trip through Redis (the queue broker and rate-limit store). Skipped when Redis is not used. */
async function checkRedis(): Promise<Check> {
  const r = redis();
  if (!r) return "skipped";
  try {
    await r.set("healthz", "1", "EX", 10);
    return (await r.get("healthz")) === "1" ? "ok" : "error";
  } catch (err) {
    console.error("healthz: redis check failed", err);
    return "error";
  }
}

export async function health() {
  const checks = { db: await checkDb(), redis: await checkRedis() };
  const ok = Object.values(checks).every((v) => v === "ok" || v === "skipped");
  return { status: ok ? 200 : 503, body: { ok, version: config.release, ...checks } };
}
