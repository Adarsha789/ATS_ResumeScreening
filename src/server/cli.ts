/** Logic behind the command-line scripts (scripts/*.ts), kept here so it can be tested. */
import { eq, sql } from "drizzle-orm";

import { db, schema } from "@/db";
import { config } from "@/lib/config";

import { createUser, userByEmail } from "./accounts";
import { hashPassword, passwordProblems } from "./passwords";
import { newSecret, otpauthUrl } from "./totp";

export class CliError extends Error {}

/** Create a staff account, or make an existing account staff and set its password. */
export async function createStaff(email: string, password: string, fullName = ""): Promise<string> {
  const problems = passwordProblems(password, { email, fullName });
  if (problems.length) throw new CliError(problems.join(" "));
  const existing = await userByEmail(email);
  if (existing) {
    await db().update(schema.users).set({ isStaff: true, passwordHash: await hashPassword(password) })
      .where(eq(schema.users.id, existing.id));
    return `${existing.email} is now staff. Enroll an authenticator next: npm run totp:enroll -- ${existing.email}`;
  }
  const user = await createUser({ email, password, fullName, isStaff: true });
  return `Staff user ${user.email} created. Enroll an authenticator next: npm run totp:enroll -- ${user.email}`;
}

/** Create a TOTP device for a staff user; returns the otpauth:// link (a login secret: never paste it anywhere). */
export async function enrollTotp(email: string, { name = "authenticator", replace = false } = {}): Promise<string> {
  const user = await userByEmail(email);
  if (!user) throw new CliError(`No user with email ${email}.`);
  if (!user.isStaff) throw new CliError(`${email} is not a staff user; the admin is for staff only.`);
  const [{ n }] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.totpDevices)
    .where(eq(schema.totpDevices.userId, user.id));
  if (n > 0) {
    if (!replace) throw new CliError(`${email} already has a TOTP device. Use --replace to start over.`);
    await db().delete(schema.totpDevices).where(eq(schema.totpDevices.userId, user.id));
  }
  const secret = newSecret();
  await db().insert(schema.totpDevices).values({ userId: user.id, name, secret });
  return otpauthUrl(secret, user.email, config.brandName);
}
