/**
 * Database access. Postgres through node-postgres in production; PGlite (Postgres compiled to WASM, in process)
 * when DATABASE_URL starts with pglite:// (local development without a database server) and in tests.
 */
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { Pool } from "pg";

import { config } from "@/lib/config";

import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export { schema };

const MIGRATIONS = "drizzle";
const state = globalThis as unknown as { __db?: Db; __dbClose?: () => Promise<void>; __dbInit?: Promise<Db> };

/** The process-wide database. Postgres connects lazily; PGlite needs initDb() first. */
export function db(): Db {
  if (state.__db) return state.__db;
  const url = config.databaseUrl;
  if (url.startsWith("pglite:")) throw new Error("PGlite database not initialised: call initDb() first");
  const pool = new Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL_SIZE || 5) });
  state.__db = drizzlePg(pool, { schema }) as unknown as Db;
  state.__dbClose = () => pool.end();
  return state.__db;
}

/** Open the database (and, with migrate, bring the schema up to date). Safe to call more than once. */
export function initDb({ migrate = false, url = config.databaseUrl } = {}): Promise<Db> {
  state.__dbInit ??= (async () => {
    if (url.startsWith("pglite:")) {
      const { PGlite } = await import("@electric-sql/pglite");
      const { drizzle } = await import("drizzle-orm/pglite");
      const path = url.slice("pglite:".length).replace(/^\/\//, "");
      if (path) (await import("node:fs")).mkdirSync(path, { recursive: true });
      const client = new PGlite(path || undefined);
      const instance = drizzle(client, { schema });
      if (migrate) await (await import("drizzle-orm/pglite/migrator")).migrate(instance, { migrationsFolder: MIGRATIONS });
      state.__db = instance as unknown as Db;
      state.__dbClose = () => client.close();
      return state.__db;
    }
    const instance = db();
    if (migrate) await migratePg(instance as never, { migrationsFolder: MIGRATIONS });
    return instance;
  })();
  return state.__dbInit;
}

export async function closeDb() {
  await state.__dbClose?.();
  state.__db = undefined;
  state.__dbClose = undefined;
  state.__dbInit = undefined;
}

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
