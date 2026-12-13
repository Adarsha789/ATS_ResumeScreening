/**
 * Recruiter and candidate workflows. Every recruiter query is scoped to the user's organization: objects of
 * other tenants are reported as not found.
 */
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";

import { DEFAULT_WEIGHTS, jobSuggestions, LABELS, redact } from "@/engine";
import { db, schema } from "@/db";
import type { Application, Job, Organization, Resume, User } from "@/db/schema";
import {
  COUNTRIES, CURRENCIES, EDUCATION_CHOICES, EMPLOYMENT_TYPES, isChoice, JOB_STATUSES, label, SALARY_PERIODS,
  SOURCES, STAGES, WORKPLACES,
} from "@/lib/choices";
import { addError, checked, type FormErrors, hasErrors, str } from "@/lib/forms";

import { isCandidate, isRecruiter } from "./accounts";
import { jobDoc, newJobSlug } from "./jobs";
import { enqueueRescore, enqueueScoring } from "./queue";
import { deleteResume, previewMatch, storeResume, UploadError, type Upload } from "./services";

const { applications, jobs, notes, organizations, resumes, stageEvents, users } = schema;

export class NotFound extends Error {}
export class Forbidden extends Error {}
export class BadRequest extends Error {}

// ---------------------------------------------------------------------------
// Application display helpers
// ---------------------------------------------------------------------------

type R = Record<string, unknown>;
const result = (a: Pick<Application, "result">) => (a.result ?? {}) as R;
const profileOf = (a: Pick<Application, "result">) => (result(a).profile ?? {}) as R;

export const blindLabel = (a: Pick<Application, "id">) => `Candidate ${String(a.id).padStart(5, "0")}`;
export const displayName = (a: Pick<Application, "name" | "result">, resume?: Pick<Resume, "originalName">) =>
  a.name || String(profileOf(a).name || "") || resume?.originalName || "";
export const band = (a: Pick<Application, "result">) => String(result(a).band ?? "");
export const bandLabel = (a: Pick<Application, "result">) => String(result(a).band_label ?? "");
export function mustSummary(a: Pick<Application, "result">): string {
  const items = (result(a).must_have ?? []) as { status: string }[];
  if (!items.length) return "";
  return `${items.filter((i) => i.status === "matched" || i.status === "listed").length}/${items.length}`;
}
export const experienceYears = (a: Pick<Application, "result">) =>
  ((result(a).experience ?? {}) as R).years as number | null | undefined;

// ---------------------------------------------------------------------------
// Tenancy
// ---------------------------------------------------------------------------

export function requireRecruiterUser(user: User | null): asserts user is User {
  if (!isRecruiter(user)) throw new Forbidden("Employer account required.");
}

export async function orgJob(user: User, id: number): Promise<Job> {
  requireRecruiterUser(user);
  if (!Number.isSafeInteger(id)) throw new NotFound();
  const [job] = await db().select().from(jobs).where(and(eq(jobs.id, id), eq(jobs.organizationId, user.organizationId!)));
  if (!job) throw new NotFound();
  return job;
}

export async function orgApplication(user: User, id: number) {
  requireRecruiterUser(user);
  if (!Number.isSafeInteger(id)) throw new NotFound();
  const [row] = await db().select().from(applications).innerJoin(jobs, eq(jobs.id, applications.jobId))
    .innerJoin(resumes, eq(resumes.id, applications.resumeId))
    .where(and(eq(applications.id, id), eq(jobs.organizationId, user.organizationId!)));
  if (!row) throw new NotFound();
  return { app: row.applications, job: row.jobs, resume: row.resumes };
}

export async function userOrganization(user: User): Promise<Organization> {
  const [org] = await db().select().from(organizations).where(eq(organizations.id, user.organizationId!));
  return org;
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export async function dashboard(user: User) {
  requireRecruiterUser(user);
  const org = await userOrganization(user);
  const jobRows = await db().select({
    job: jobs,
    nApps: sql<number>`count(${applications.id})::int`,
    nNew: sql<number>`(count(${applications.id}) filter (where ${applications.stage} = 'new'))::int`,
    nShort: sql<number>`(count(${applications.id}) filter (where ${applications.stage} = 'shortlisted'))::int`,
  }).from(jobs).leftJoin(applications, eq(applications.jobId, jobs.id))
    .where(eq(jobs.organizationId, org.id)).groupBy(jobs.id).orderBy(asc(jobs.status), desc(jobs.createdAt));
  const recent = await db().select({ app: applications, jobTitle: jobs.title, resumeName: resumes.originalName })
    .from(applications).innerJoin(jobs, eq(jobs.id, applications.jobId))
    .innerJoin(resumes, eq(resumes.id, applications.resumeId))
    .where(eq(jobs.organizationId, org.id)).orderBy(desc(applications.createdAt)).limit(8);
  return {
    org,
    jobs: jobRows,
    recent: recent.map(({ app, jobTitle, resumeName }) => ({
      jobTitle, id: app.id, score: app.score, status: app.status, stage: app.stage, createdAt: app.createdAt, band: band(app),
      name: org.blindScreening ? blindLabel(app) : displayName(app, { originalName: resumeName }),
    })),
  };
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

export type JobInput = Omit<typeof jobs.$inferInsert, "id" | "organizationId" | "slug" | "createdById" | "createdAt" |
  "updatedAt" | "weights" | "publishedAt">;

const optionalInt = (value: string, field: string, errors: FormErrors, { min = 0, max = 2147483647 } = {}) => {
  if (!value) return null;
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    addError(errors, field, `Ensure this value is a whole number between ${min} and ${max}.`);
    return null;
  }
  return Number(value);
};

/** Parse and validate the job form. */
export function parseJobForm(form: FormData): { input: JobInput; errors: FormErrors } {
  const errors: FormErrors = {};
  const required = (name: string, max: number) => {
    const value = str(form, name);
    if (!value) addError(errors, name, "This field is required.");
    else if (value.length > max) addError(errors, name, `Ensure this value has at most ${max} characters.`);
    return value.slice(0, max);
  };
  const optional = (name: string, max: number) => {
    const value = str(form, name);
    if (value.length > max) addError(errors, name, `Ensure this value has at most ${max} characters.`);
    return value.slice(0, max);
  };
  const choice = (name: string, choices: typeof STAGES, fallback: string) => {
    const value = str(form, name) || fallback;
    if (!isChoice(choices, value)) addError(errors, name, "Select a valid choice.");
    return value;
  };

  const minYearsRaw = str(form, "min_years");
  let minYears: number | null = null;
  if (minYearsRaw) {
    if (!/^\d{1,3}(\.\d)?$/.test(minYearsRaw)) addError(errors, "min_years", "Enter a number with at most one decimal place (0-999.9).");
    else minYears = Number(minYearsRaw);
  }
  const eduRaw = str(form, "education_level");
  if (eduRaw && !isChoice(EDUCATION_CHOICES, eduRaw)) addError(errors, "education_level", "Select a valid choice.");
  const validThrough = str(form, "valid_through");
  if (validThrough && (!/^\d{4}-\d{2}-\d{2}$/.test(validThrough) || Number.isNaN(Date.parse(validThrough)))) {
    addError(errors, "valid_through", "Enter a valid date.");
  }
  const input: JobInput = {
    title: required("title", 160),
    department: optional("department", 120),
    employmentType: choice("employment_type", EMPLOYMENT_TYPES, "FULL_TIME"),
    workplace: choice("workplace", WORKPLACES, "onsite"),
    city: optional("city", 120),
    country: choice("country", COUNTRIES, "NP"),
    description: required("description", 50000),
    mustHave: optional("must_have", 5000),
    niceToHave: optional("nice_to_have", 5000),
    minYears,
    educationLevel: eduRaw && !errors.education_level ? Number(eduRaw) : null,
    salaryMin: optionalInt(str(form, "salary_min"), "salary_min", errors),
    salaryMax: optionalInt(str(form, "salary_max"), "salary_max", errors),
    salaryCurrency: choice("salary_currency", CURRENCIES, "NPR"),
    salaryPeriod: choice("salary_period", SALARY_PERIODS, "MONTH"),
    showSalary: checked(form, "show_salary"),
    validThrough: validThrough && !errors.valid_through ? validThrough : null,
    status: choice("status", JOB_STATUSES, "draft"),
  };
  if (input.salaryMin && input.salaryMax && input.salaryMin > input.salaryMax) {
    addError(errors, "salary_max", "Maximum must be at least the minimum.");
  }
  return { input, errors };
}

export async function createJob(user: User, form: FormData): Promise<{ job?: Job; errors: FormErrors }> {
  requireRecruiterUser(user);
  const { input, errors } = parseJobForm(form);
  if (hasErrors(errors)) return { errors };
  const org = await userOrganization(user);
  const [job] = await db().insert(jobs).values({
    ...input, organizationId: org.id, createdById: user.id, slug: newJobSlug(input.title, org.name, input.city ?? ""),
    publishedAt: input.status === "open" ? new Date() : null,
  }).returning();
  return { job, errors };
}

const REQUIREMENT_FIELDS = ["description", "title", "mustHave", "niceToHave", "minYears", "educationLevel"] as const;

/** Save a job; returns rescored=true when requirements changed and existing candidates are re-scored. */
export async function updateJob(user: User, id: number, form: FormData):
  Promise<{ job?: Job; errors: FormErrors; rescored?: boolean }> {
  const before = await orgJob(user, id);
  const { input, errors } = parseJobForm(form);
  if (hasErrors(errors)) return { errors };
  const [job] = await db().update(jobs).set({
    ...input, updatedAt: new Date(),
    publishedAt: input.status === "open" && !before.publishedAt ? new Date() : before.publishedAt,
  }).where(eq(jobs.id, before.id)).returning();
  const changed = REQUIREMENT_FIELDS.some((f) => (before[f] ?? null) !== (job[f] ?? null));
  let rescored = false;
  if (changed) {
    const [{ n }] = await db().select({ n: count() }).from(applications).where(eq(applications.jobId, job.id));
    if (n > 0) {
      await enqueueRescore(job.id);
      rescored = true;
    }
  }
  return { job, errors, rescored };
}

/** Auto-fill must-have/nice-to-have/years/education from a pasted description. */
export function analyzeDescription(description: string, title: string) {
  const text = description.slice(0, 30000);
  if (text.split(/\s+/).filter(Boolean).length < 15) return { ok: false as const, error: "Paste a longer job description first." };
  return { ok: true as const, ...jobSuggestions(text, title.slice(0, 160)) };
}

export interface PipelineFilters { stage?: string; min?: string; must?: string }

export async function pipeline(user: User, id: number, filters: PipelineFilters) {
  const job = await orgJob(user, id);
  const org = await userOrganization(user);
  const blind = org.blindScreening;
  const stage = isChoice(STAGES, filters.stage) ? filters.stage : "";
  const minScore = /^\d+$/.test(filters.min ?? "") ? filters.min! : "";
  const mustOnly = filters.must === "1";
  const conditions = [eq(applications.jobId, job.id)];
  if (stage) conditions.push(eq(applications.stage, stage));
  if (minScore) conditions.push(sql`${applications.score} >= ${Number(minScore)}`);
  let rows = await db().select({ app: applications, resumeName: resumes.originalName }).from(applications)
    .innerJoin(resumes, eq(resumes.id, applications.resumeId)).where(and(...conditions));
  if (mustOnly) rows = rows.filter((r) => result(r.app).meets_all_must_haves);
  rows.sort((a, b) => Number(a.app.status !== "done") - Number(b.app.status !== "done") ||
    (b.app.score ?? 0) - (a.app.score ?? 0) || a.app.createdAt.getTime() - b.app.createdAt.getTime());
  const counts = Object.fromEntries((await db().select({ stage: applications.stage, n: count() }).from(applications)
    .where(eq(applications.jobId, job.id)).groupBy(applications.stage)).map((r) => [r.stage, r.n]));
  const pending = await pendingCount(job.id);
  return {
    job, blind, stage, minScore, mustOnly, counts, pending, jobDoc: jobDoc(job),
    total: Object.values(counts).reduce((s: number, n) => s + Number(n), 0),
    applications: rows.map(({ app, resumeName }) => ({
      id: app.id, status: app.status, score: app.score, stage: app.stage, error: app.error, source: app.source,
      band: band(app), bandLabel: bandLabel(app), mustSummary: mustSummary(app), years: experienceYears(app),
      name: blind ? blindLabel(app) : displayName(app, { originalName: resumeName }),
      email: blind ? "" : app.email,
    })),
  };
}

async function pendingCount(jobId: number) {
  const [{ n }] = await db().select({ n: count() }).from(applications)
    .where(and(eq(applications.jobId, jobId), inArray(applications.status, ["pending", "processing"])));
  return n;
}

/** Polled by the pipeline page while resumes are being analysed. */
export async function jobStatus(user: User, id: number) {
  const job = await orgJob(user, id);
  const [{ n }] = await db().select({ n: count() }).from(applications).where(eq(applications.jobId, job.id));
  return { pending: await pendingCount(job.id), total: n };
}

export async function uploadResumes(user: User, id: number, uploads: Upload[]) {
  const job = await orgJob(user, id);
  const created: number[] = [];
  const errors: string[] = [];
  let skipped = 0;
  for (const upload of uploads) {
    let resume: Resume;
    try {
      resume = await storeResume(upload, { organizationId: job.organizationId, extract: false });
    } catch (err) {
      if (err instanceof UploadError) {
        errors.push(err.message);
        continue;
      }
      throw err;
    }
    const [app] = await db().insert(applications).values({ jobId: job.id, resumeId: resume.id,
      resumeSha256: resume.sha256, source: "uploaded" }).onConflictDoNothing().returning();
    if (app) created.push(app.id);
    else {
      await deleteResume(resume);
      skipped += 1;
    }
  }
  await enqueueScoring(created);
  return { created: created.length, skipped, errors };
}

const WEIGHT_KEYS = Object.keys(DEFAULT_WEIGHTS);
export const weightFields = () => WEIGHT_KEYS.map((key) => ({ key, label: LABELS[key] }));
export const currentWeights = (job: Job) => ({ ...DEFAULT_WEIGHTS, ...(job.weights ?? {}) });

export function parseWeights(form: FormData): { weights: Record<string, number>; errors: FormErrors } {
  const errors: FormErrors = {};
  const weights: Record<string, number> = {};
  for (const key of WEIGHT_KEYS) {
    const raw = str(form, key);
    if (!/^\d+$/.test(raw) || Number(raw) > 100) addError(errors, key, "Enter a whole number from 0 to 100.");
    else weights[key] = Number(raw);
  }
  if (!hasErrors(errors) && !Object.values(weights).some(Boolean)) addError(errors, "__all__", "At least one weight must be above zero.");
  return { weights, errors };
}

export async function saveWeights(user: User, id: number, form: FormData): Promise<FormErrors> {
  const job = await orgJob(user, id);
  const { weights, errors } = parseWeights(form);
  if (hasErrors(errors)) return errors;
  await db().update(jobs).set({ weights, updatedAt: new Date() }).where(eq(jobs.id, job.id));
  await enqueueRescore(job.id);
  return errors;
}

const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export async function exportCsv(user: User, id: number): Promise<{ filename: string; csv: string }> {
  const job = await orgJob(user, id);
  const { blindScreening: blind } = await userOrganization(user);
  const rows = await db().select({ app: applications, resumeName: resumes.originalName }).from(applications)
    .innerJoin(resumes, eq(resumes.id, applications.resumeId)).where(eq(applications.jobId, job.id))
    .orderBy(asc(applications.id));
  rows.sort((a, b) => (b.app.score ?? -1) - (a.app.score ?? -1));
  const lines = [["Rank", "Candidate", "Email", "Phone", "Score", "Match", "Must-haves", "Experience (yrs)", "Stage",
    "Source", "Applied"]];
  rows.forEach(({ app, resumeName }, i) => {
    const years = experienceYears(app);
    lines.push([String(i + 1), blind ? blindLabel(app) : displayName(app, { originalName: resumeName }),
      blind ? "" : app.email, blind ? "" : app.phone, app.score === null ? "" : String(app.score), bandLabel(app),
      mustSummary(app), years === null || years === undefined ? "" : String(years), label(STAGES, app.stage),
      label(SOURCES, app.source), app.createdAt.toISOString().slice(0, 10)]);
  });
  return { filename: `${job.slug}-candidates.csv`, csv: lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n" };
}

// ---------------------------------------------------------------------------
// Candidate review
// ---------------------------------------------------------------------------

export async function applicationDetail(user: User, id: number, reveal: boolean) {
  const { app, job, resume } = await orgApplication(user, id);
  const org = await userOrganization(user);
  const blind = org.blindScreening && !reveal;
  const r = result(app);
  const text = blind ? redact(resume.text, String(profileOf(app).name || "") || app.name) : resume.text;
  const siblings = (await db().select({ id: applications.id }).from(applications)
    .where(and(eq(applications.jobId, job.id), eq(applications.status, "done")))
    .orderBy(sql`${applications.score} desc nulls last`, asc(applications.createdAt))).map((s) => s.id);
  const idx = siblings.indexOf(app.id);
  const noteRows = await db().select({ note: notes, author: users }).from(notes)
    .leftJoin(users, eq(users.id, notes.authorId)).where(eq(notes.applicationId, app.id)).orderBy(desc(notes.createdAt));
  const events = await db().select({ event: stageEvents, actor: users }).from(stageEvents)
    .leftJoin(users, eq(users.id, stageEvents.actorId)).where(eq(stageEvents.applicationId, app.id))
    .orderBy(desc(stageEvents.createdAt)).limit(20);
  const profile = profileOf(app);
  return {
    job, blind, resumeText: text,
    // The engine's profile holds name, email, phone and links: never hand it out while identity is hidden.
    result: blind ? { ...r, profile: {} } : r,
    app: {
      id: app.id, status: app.status, stage: app.stage, error: app.error, source: app.source, createdAt: app.createdAt,
      name: blind ? blindLabel(app) : displayName(app, resume),
      email: blind ? "" : app.email, phone: blind ? "" : app.phone,
      links: blind ? [] : ((profile.links ?? []) as string[]),
      coverLetter: app.coverLetter ? (blind ? "Hidden while blind screening is on." : app.coverLetter) : "",
      resumeId: resume.id, resumeName: resume.originalName,
    },
    rank: idx >= 0 ? idx + 1 : null, rankedTotal: siblings.length,
    prevId: idx > 0 ? siblings[idx - 1] : null,
    nextId: idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null,
    notes: noteRows.map(({ note, author }) => ({ id: note.id, body: note.body, createdAt: note.createdAt,
      author: author ? author.fullName || author.email : "Deleted user" })),
    events: events.map(({ event, actor }) => ({ id: event.id, toStage: event.toStage, createdAt: event.createdAt,
      actor: actor ? actor.fullName || actor.email : "System" })),
  };
}

export async function moveStage(user: User, id: number, to: string): Promise<string> {
  const { app } = await orgApplication(user, id);
  if (!isChoice(STAGES, to)) throw new BadRequest("Unknown stage");
  if (to !== app.stage) {
    await db().transaction(async (tx) => {
      await tx.insert(stageEvents).values({ applicationId: app.id, fromStage: app.stage, toStage: to, actorId: user.id });
      await tx.update(applications).set({ stage: to, updatedAt: new Date() }).where(eq(applications.id, app.id));
    });
  }
  return label(STAGES, to);
}

export async function addNote(user: User, id: number, body: string) {
  const { app } = await orgApplication(user, id);
  const text = body.trim().slice(0, 4000);
  if (text) await db().insert(notes).values({ applicationId: app.id, authorId: user.id, body: text });
}

export async function rescoreApplication(user: User, id: number) {
  const { app } = await orgApplication(user, id);
  await db().update(applications).set({ status: "pending", updatedAt: new Date() }).where(eq(applications.id, app.id));
  await enqueueScoring([app.id]);
}

/**
 * The resume a user may download: their own, one uploaded by their organization, or one that applied to their
 * organization's jobs. Others are not found; with blind screening on, recruiters must reveal first.
 */
export async function downloadableResume(user: User, resumeId: number, reveal: boolean): Promise<Resume> {
  if (!Number.isSafeInteger(resumeId)) throw new NotFound();
  const [resume] = await db().select().from(resumes).where(eq(resumes.id, resumeId));
  if (!resume) throw new NotFound();
  let allowed = resume.ownerId === user.id;
  if (!allowed && isRecruiter(user)) {
    allowed = resume.organizationId === user.organizationId || (await db().select({ id: applications.id })
      .from(applications).innerJoin(jobs, eq(jobs.id, applications.jobId))
      .where(and(eq(applications.resumeId, resume.id), eq(jobs.organizationId, user.organizationId!))).limit(1)).length > 0;
  }
  if (!allowed) throw new NotFound();
  if (isRecruiter(user) && (await userOrganization(user)).blindScreening && !reveal) {
    throw new Forbidden("Blind screening is on. Reveal the candidate first.");
  }
  return resume;
}

// ---------------------------------------------------------------------------
// Candidate (job seeker)
// ---------------------------------------------------------------------------

export function requireCandidateUser(user: User | null): asserts user is User {
  if (!isCandidate(user)) throw new Forbidden("Job seeker account required.");
}

export async function candidateHome(user: User) {
  requireCandidateUser(user);
  const apps = await db().select({ app: applications, job: jobs, orgName: organizations.name }).from(applications)
    .innerJoin(jobs, eq(jobs.id, applications.jobId)).innerJoin(organizations, eq(organizations.id, jobs.organizationId))
    .where(eq(applications.candidateId, user.id)).orderBy(desc(applications.createdAt));
  const own = await db().select().from(resumes).where(eq(resumes.ownerId, user.id)).orderBy(desc(resumes.createdAt));
  return { applications: apps, resumes: own };
}

export async function candidateUpload(user: User, upload: Upload): Promise<Resume> {
  requireCandidateUser(user);
  const resume = await storeResume(upload, { ownerId: user.id });
  const [hasDefault] = await db().select({ id: resumes.id }).from(resumes)
    .where(and(eq(resumes.ownerId, user.id), eq(resumes.isDefault, true))).limit(1);
  if (!hasDefault) {
    await db().update(resumes).set({ isDefault: true }).where(eq(resumes.id, resume.id));
    resume.isDefault = true;
  }
  return resume;
}

/** Delete a saved resume; false when it is attached to an application. */
export async function candidateDeleteResume(user: User, id: number): Promise<boolean> {
  requireCandidateUser(user);
  const [resume] = await db().select().from(resumes).where(and(eq(resumes.id, id), eq(resumes.ownerId, user.id)));
  if (!resume) throw new NotFound();
  const [used] = await db().select({ id: applications.id }).from(applications).where(eq(applications.resumeId, id)).limit(1);
  if (used) return false;
  await deleteResume(resume);
  return true;
}

/** "Check my match": score the candidate's resume against an open job. Nothing is stored. */
export async function candidateMatch(user: User, slug: string, resumeId?: number) {
  requireCandidateUser(user);
  const [row] = await db().select().from(jobs).innerJoin(organizations, eq(organizations.id, jobs.organizationId))
    .where(and(eq(jobs.slug, slug), eq(jobs.status, "open")));
  if (!row) throw new NotFound();
  const usable = (await db().select().from(resumes).where(eq(resumes.ownerId, user.id))
    .orderBy(desc(resumes.isDefault), desc(resumes.createdAt))).filter((r) => r.text);
  const resume = resumeId ? usable.find((r) => r.id === resumeId) : usable[0];
  if (!resume) return null;
  return { job: row.jobs, org: row.organizations, resume, result: await previewMatch(row.jobs, resume.text) };
}

