/** Bring the database schema up to date (run before starting the web server). */
import { closeDb, initDb } from "@/db";

await initDb({ migrate: true });
await closeDb();
console.info("migrations applied");
