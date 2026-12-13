/** Staff administration: sign-in with password plus an authenticator code, and the admin data views. */
import { and, count, desc, eq, ilike, or } from "drizzle-orm";

import { db, schema } from "@/db";
import type { User } from "@/db/schema";

import { authenticate } from "./accounts";
import { verifyTotp } from "./totp";

const { applications, jobs, organizations, totpDevices, users } = schema;

/** Check password and TOTP code; returns the staff user, or null with no hint about which part was wrong. */
export async function adminSignIn(email: string, password: string, code: string): Promise<User | null> {
  const user = await authenticate(email, password);
  if (!user || !user.isStaff) return null;
  const devices = await db().select().from(totpDevices).where(eq(totpDevices.userId, user.id));
  for (const device of devices) {
    const step = verifyTotp(device.secret, code, device.lastStep);
    if (step !== null) {
      // Only accept the step if no concurrent sign-in used it first.
      const updated = await db().update(totpDevices).set({ lastStep: step })
        .where(and(eq(totpDevices.id, device.id), eq(totpDevices.lastStep, device.lastStep))).returning();
      if (updated.length) return user;
    }
  }
  return null;
}

export async function overview() {
  const [[u], [o], [j], [a]] = await Promise.all([
    db().select({ n: count() }).from(users), db().select({ n: count() }).from(organizations),
    db().select({ n: count() }).from(jobs), db().select({ n: count() }).from(applications)]);
  return { users: u.n, organizations: o.n, jobs: j.n, applications: a.n };
}

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function listUsers(q = "") {
  const query = db().select({ user: users, orgName: organizations.name }).from(users)
    .leftJoin(organizations, eq(organizations.id, users.organizationId));
  return (q ? query.where(or(ilike(users.email, like(q)), ilike(users.fullName, like(q)))) : query)
    .orderBy(desc(users.dateJoined)).limit(200);
}

export function listOrganizations(q = "") {
  const query = db().select().from(organizations);
  return (q ? query.where(or(ilike(organizations.name, like(q)), ilike(organizations.slug, like(q)))) : query)
    .orderBy(organizations.name).limit(200);
}

export function listJobs(q = "") {
  const query = db().select({ job: jobs, orgName: organizations.name }).from(jobs)
    .innerJoin(organizations, eq(organizations.id, jobs.organizationId));
  return (q ? query.where(or(ilike(jobs.title, like(q)), ilike(organizations.name, like(q)))) : query)
    .orderBy(desc(jobs.createdAt)).limit(200);
}

export function listApplications(q = "") {
  const query = db().select({ app: applications, jobTitle: jobs.title }).from(applications)
    .innerJoin(jobs, eq(jobs.id, applications.jobId));
  return (q ? query.where(or(ilike(applications.name, like(q)), ilike(applications.email, like(q)), ilike(jobs.title, like(q)))) : query)
    .orderBy(desc(applications.createdAt)).limit(200);
}

/** Activate or deactivate an account; staff cannot lock themselves out. */
export async function setUserActive(actor: User, userId: number, active: boolean) {
  if (actor.id === userId) return false;
  await db().update(users).set({ isActive: active }).where(eq(users.id, userId));
  if (!active) await db().delete(schema.sessions).where(eq(schema.sessions.userId, userId));
  return true;
}

export async function setJobStatus(jobId: number, status: "open" | "closed" | "draft") {
  await db().update(jobs).set({ status, updatedAt: new Date() }).where(eq(jobs.id, jobId));
}
