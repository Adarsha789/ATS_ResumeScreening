/** Users, organizations, sessions and password resets. */
import { createHash, randomBytes } from "node:crypto";

import { and, eq, gt, isNull } from "drizzle-orm";

import { db, schema } from "@/db";
import type { Organization, User } from "@/db/schema";
import { COUNTRIES, isChoice } from "@/lib/choices";
import { config } from "@/lib/config";
import { addError, checked, EMAIL_RE, type FormErrors, hasErrors, isUrl, str } from "@/lib/forms";
import { randomString, slugify } from "@/lib/text";

import { sendMail } from "./mail";
import { hashPassword, passwordProblems, verifyPassword } from "./passwords";

const { organizations, passwordResets, sessions, users } = schema;

export const SESSION_COOKIE = "sid";
export const SESSION_DAYS = 14;

export const isRecruiter = (u: User | null | undefined): boolean =>
  !!u && u.accountType === "recruiter" && u.organizationId !== null;
export const isCandidate = (u: User | null | undefined): boolean => !!u && u.accountType === "candidate";
export const shortName = (u: User) => (u.fullName || u.email).split(/\s+/)[0];
export const fullName = (u: Pick<User, "fullName" | "email"> | null | undefined) => (u ? u.fullName || u.email : "");

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

export async function createSession(userId: number, { otpVerified = false } = {}): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db().insert(sessions).values({ id: tokenHash(token), userId, otpVerified,
    expiresAt: new Date(Date.now() + SESSION_DAYS * 86400_000) });
  await db().update(users).set({ lastLogin: new Date() }).where(eq(users.id, userId));
  return token;
}

export interface SessionInfo { user: User; otpVerified: boolean; token: string }

export async function sessionFromToken(token: string | undefined | null): Promise<SessionInfo | null> {
  if (!token) return null;
  const [row] = await db().select().from(sessions).innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, tokenHash(token)), gt(sessions.expiresAt, new Date())));
  if (!row || !row.users.isActive) return null;
  return { user: row.users, otpVerified: row.sessions.otpVerified, token };
}

export async function markOtpVerified(token: string) {
  await db().update(sessions).set({ otpVerified: true }).where(eq(sessions.id, tokenHash(token)));
}

export async function deleteSession(token: string | undefined | null) {
  if (token) await db().delete(sessions).where(eq(sessions.id, tokenHash(token)));
}

export function cookieValue(cookieHeader: string | null, name: string): string | null {
  for (const part of (cookieHeader ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

export const sessionCookieOptions = () => ({
  httpOnly: true, sameSite: "lax" as const, secure: config.secureCookies, path: "/", maxAge: SESSION_DAYS * 86400,
});

// ---------------------------------------------------------------------------
// Users and organizations
// ---------------------------------------------------------------------------

export async function userByEmail(email: string): Promise<User | null> {
  const [row] = await db().select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  return row ?? null;
}

export async function createUser(input: { email: string; password?: string; fullName?: string;
  accountType?: string; organizationId?: number | null; orgRole?: string; isStaff?: boolean }): Promise<User> {
  const [row] = await db().insert(users).values({
    email: input.email.trim().toLowerCase(), passwordHash: input.password ? await hashPassword(input.password) : "",
    fullName: input.fullName ?? "", accountType: input.accountType ?? "candidate",
    organizationId: input.organizationId ?? null, orgRole: input.orgRole ?? "", isStaff: input.isStaff ?? false,
  }).returning();
  return row;
}

export async function createOrganization(input: { name: string } & Partial<Omit<Organization, "id" | "slug">>):
  Promise<Organization> {
  const base = slugify(input.name).slice(0, 150) || "company";
  let slug = base;
  while ((await db().select({ id: organizations.id }).from(organizations).where(eq(organizations.slug, slug))).length) {
    slug = `${base}-${randomString(4)}`;
  }
  const [row] = await db().insert(organizations).values({ ...input, slug }).returning();
  return row;
}

export async function signup(form: FormData): Promise<{ user?: User; errors: FormErrors }> {
  const errors: FormErrors = {};
  const accountType = str(form, "account_type") || "candidate";
  const fullNameValue = str(form, "full_name", 1000);
  const email = str(form, "email").toLowerCase();
  const companyName = str(form, "company_name", 1000);
  const password = String(form.get("password") ?? "");
  if (!["candidate", "recruiter"].includes(accountType)) addError(errors, "account_type", "Select a valid choice.");
  if (!fullNameValue) addError(errors, "full_name", "This field is required.");
  else if (fullNameValue.length > 150) addError(errors, "full_name", "Ensure this value has at most 150 characters.");
  if (!email) addError(errors, "email", "This field is required.");
  else if (!EMAIL_RE.test(email) || email.length > 254) addError(errors, "email", "Enter a valid email address.");
  else if (await userByEmail(email)) addError(errors, "email", "An account with this email already exists. Log in instead.");
  if (companyName.length > 160) addError(errors, "company_name", "Ensure this value has at most 160 characters.");
  if (accountType === "recruiter" && !companyName) addError(errors, "company_name", "Enter your company name.");
  if (!password) addError(errors, "password", "This field is required.");
  else for (const p of passwordProblems(password, { email, fullName: fullNameValue })) addError(errors, "password", p);
  if (!checked(form, "accept_terms")) addError(errors, "accept_terms", "This field is required.");
  if (hasErrors(errors)) return { errors };

  let organizationId: number | null = null;
  if (accountType === "recruiter") organizationId = (await createOrganization({ name: companyName })).id;
  const user = await createUser({ email, password, fullName: fullNameValue, accountType, organizationId,
    orgRole: organizationId ? "owner" : "" });
  return { user, errors };
}

export async function authenticate(email: string, password: string): Promise<User | null> {
  const user = await userByEmail(email);
  // Hash anyway when the user is unknown so response time does not reveal which emails exist.
  if (!user || !user.passwordHash) {
    await verifyPassword(password, "scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA");
    return null;
  }
  if (!(await verifyPassword(password, user.passwordHash)) || !user.isActive) return null;
  return user;
}

export async function setPassword(userId: number, password: string) {
  await db().update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, userId));
  await db().delete(sessions).where(eq(sessions.userId, userId)); // sign out everywhere
}

// ---------------------------------------------------------------------------
// Password reset
// ---------------------------------------------------------------------------

const RESET_HOURS = 1;

export async function requestPasswordReset(email: string, siteUrl = config.siteUrl) {
  const user = await userByEmail(email);
  if (!user || !user.isActive || !user.passwordHash) return; // say nothing about which emails exist
  const token = randomBytes(32).toString("base64url");
  await db().insert(passwordResets).values({ id: tokenHash(token), userId: user.id,
    expiresAt: new Date(Date.now() + RESET_HOURS * 3600_000) });
  const signature = config.showCompany ? `${config.brandName}, by ${config.companyName}` : config.brandName;
  await sendMail({
    to: user.email,
    subject: `Reset your ${config.brandName} password`,
    text: `Hello,\n\nSomeone asked to reset the password for ${user.email}. If that was you, open this link ` +
      `(valid for ${RESET_HOURS} hour):\n\n${siteUrl}/accounts/reset/${token}/\n\n` +
      `If you didn't ask for this, you can ignore this email.\n\n${signature}`,
  });
}

export async function resetTokenUser(token: string): Promise<User | null> {
  const [row] = await db().select().from(passwordResets).innerJoin(users, eq(users.id, passwordResets.userId))
    .where(and(eq(passwordResets.id, tokenHash(token)), gt(passwordResets.expiresAt, new Date()),
      isNull(passwordResets.usedAt)));
  return row && row.users.isActive ? row.users : null;
}

export async function resetPassword(token: string, form: FormData): Promise<{ ok: boolean; errors: FormErrors }> {
  const errors: FormErrors = {};
  const user = await resetTokenUser(token);
  if (!user) return { ok: false, errors: { __all__: ["This reset link is invalid or has already been used."] } };
  const p1 = String(form.get("new_password1") ?? "");
  const p2 = String(form.get("new_password2") ?? "");
  if (!p1) addError(errors, "new_password1", "This field is required.");
  if (p1 !== p2) addError(errors, "new_password2", "The two password fields didn’t match.");
  else for (const p of passwordProblems(p1, user)) addError(errors, "new_password2", p);
  if (hasErrors(errors)) return { ok: false, errors };
  await db().update(passwordResets).set({ usedAt: new Date() }).where(eq(passwordResets.id, tokenHash(token)));
  await setPassword(user.id, p1);
  return { ok: true, errors };
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function updateSettings(user: User, form: FormData): Promise<FormErrors> {
  const errors: FormErrors = {};
  const profile = { fullName: str(form, "p-full_name"), phone: str(form, "p-phone") };
  if (!profile.fullName) addError(errors, "p-full_name", "This field is required.");
  if (profile.fullName.length > 150) addError(errors, "p-full_name", "Ensure this value has at most 150 characters.");
  if (profile.phone.length > 32) addError(errors, "p-phone", "Ensure this value has at most 32 characters.");

  let org: Partial<Organization> | null = null;
  if (isRecruiter(user)) {
    org = { name: str(form, "o-name"), website: str(form, "o-website"), industry: str(form, "o-industry"),
      city: str(form, "o-city"), country: str(form, "o-country"), about: str(form, "o-about", 20000),
      blindScreening: checked(form, "o-blind_screening") };
    if (!org.name) addError(errors, "o-name", "This field is required.");
    for (const [field, max] of [["name", 160], ["website", 200], ["industry", 120], ["city", 120]] as const) {
      if (String(org[field] ?? "").length > max) addError(errors, `o-${field}`, `Ensure this value has at most ${max} characters.`);
    }
    if (org.website && !isUrl(org.website)) addError(errors, "o-website", "Enter a valid URL.");
    if (!isChoice(COUNTRIES, org.country)) addError(errors, "o-country", "Select a valid choice.");
  }
  if (hasErrors(errors)) return errors;
  await db().update(users).set(profile).where(eq(users.id, user.id));
  if (org && user.organizationId) await db().update(organizations).set(org).where(eq(organizations.id, user.organizationId));
  return errors;
}

export async function organizationOf(user: User): Promise<Organization | null> {
  if (!user.organizationId) return null;
  const [row] = await db().select().from(organizations).where(eq(organizations.id, user.organizationId));
  return row ?? null;
}

