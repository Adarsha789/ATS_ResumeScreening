/**
 * Enroll an authenticator app (TOTP) for a staff user: npm run totp:enroll -- <email> [--name phone] [--replace]
 * Run it on the server and scan the QR code. The output is a login secret: do not paste it into chat, tickets or logs.
 */
import qrcode from "qrcode-terminal";

import { closeDb, initDb } from "@/db";
import { CliError, enrollTotp } from "@/server/cli";

const args = process.argv.slice(2);
const replace = args.includes("--replace");
const nameIdx = args.indexOf("--name");
const name = nameIdx >= 0 ? args[nameIdx + 1] : "authenticator";
const email = args.find((a, i) => !a.startsWith("--") && (nameIdx < 0 || i !== nameIdx + 1));
if (!email) {
  console.error("usage: npm run totp:enroll -- <email> [--name <device>] [--replace]");
  process.exit(2);
}
await initDb();
try {
  const url = await enrollTotp(email, { name, replace });
  qrcode.generate(url, { small: true }, (art: string) => console.info(art));
  console.info(url);
  console.info(`TOTP device '${name}' created for ${email}. Scan it now.`);
} catch (err) {
  if (!(err instanceof CliError)) throw err;
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await closeDb();
}
