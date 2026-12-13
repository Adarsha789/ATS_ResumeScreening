/** Test database (in-memory PGlite, migrated) and fixtures for the server tests. */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach } from "vitest";

import { closeDb, db, initDb } from "@/db";
import { createOrganization, createUser } from "@/server/accounts";
import { resetRateLimits } from "@/server/ratelimit";

export const FIX = join(import.meta.dirname, "..", "fixtures");
export const fixture = (name: string) => readFileSync(join(FIX, name), "utf8");
export const upload = (name: string, as = name.replace("resume_", "")) =>
  ({ name: as, data: new Uint8Array(readFileSync(join(FIX, name))) });
export const file = (name: string, as = name.replace("resume_", "")) =>
  new File([readFileSync(join(FIX, name))], as, { type: "text/plain" });

export function form(fields: Record<string, string | File | (string | File)[]>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const item of Array.isArray(v) ? v : [v]) f.append(k, item);
  return f;
}

/** A migrated in-memory database per test file, emptied before each test. */
export function useTestDb() {
  let media = "";
  beforeAll(async () => {
    media = mkdtempSync(join(tmpdir(), "iqhire-media-"));
    process.env.MEDIA_ROOT = media;
    process.env.DATABASE_URL = "pglite:";
    delete process.env.REDIS_URL;
    delete process.env.AWS_STORAGE_BUCKET_NAME;
    await initDb({ migrate: true });
  });
  beforeEach(async () => {
    resetRateLimits();
    const res = await db().execute(sql`select tablename from pg_tables where schemaname = 'public'`);
    const rows = ((res as unknown as { rows?: { tablename: string }[] }).rows ?? (res as unknown as { tablename: string }[]));
    const tables = rows.map((r) => `"${r.tablename}"`);
    if (tables.length) await db().execute(sql.raw(`truncate ${tables.join(", ")} restart identity cascade`));
  });
  afterAll(async () => {
    await closeDb();
    rmSync(media, { recursive: true, force: true });
  });
}

export async function recruiterSetup() {
  const org = await createOrganization({ name: "PayNepal", city: "Kathmandu" });
  const recruiter = await createUser({ email: "hr@paynepal.test", password: "S3cure-pass!", fullName: "HR Lead",
    accountType: "recruiter", organizationId: org.id, orgRole: "owner" });
  return { org, recruiter };
}
