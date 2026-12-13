/**
 * Create a staff user for the admin: npm run admin:create -- <email> ["Full name"]
 * The password is read from the ADMIN_PASSWORD environment variable or asked for without echo.
 */
import { createInterface } from "node:readline";

import { closeDb, initDb } from "@/db";
import { CliError, createStaff } from "@/server/cli";

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const write = (rl as unknown as { _writeToOutput: (s: string) => void });
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
    write._writeToOutput = () => undefined;
  });
}

const [email, fullName = ""] = process.argv.slice(2);
if (!email) {
  console.error("usage: npm run admin:create -- <email> [\"Full name\"]");
  process.exit(2);
}
await initDb();
try {
  const password = process.env.ADMIN_PASSWORD || (await askHidden("Password: "));
  console.info(await createStaff(email, password, fullName));
} catch (err) {
  if (!(err instanceof CliError)) throw err;
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await closeDb();
}
