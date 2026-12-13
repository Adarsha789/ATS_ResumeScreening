/** Public site: job board, careers pages, applications and the free resume checker. */
import { and, desc, eq, ilike, isNull, ne, or, gte, sql, type SQL } from "drizzle-orm";

import { analyzeJob, ExtractionError, extractText, parseResume, profileDict, resumeChecks, scoreResume } from "@/engine";
import { db, schema } from "@/db";
import type { Job, Organization, User } from "@/db/schema";
import { EMPLOYMENT_TYPES, isChoice, WORKPLACES } from "@/lib/choices";
import { config } from "@/lib/config";
import { addError, checked, EMAIL_RE, type FormErrors, hasErrors, str } from "@/lib/forms";
import { slugify, todayIso } from "@/lib/text";

import { isRecruiter } from "./accounts";
import { isPublic, jobDoc } from "./jobs";
import { enqueueScoring } from "./queue";
import { readUpload, storeResume, UploadError, validateUpload } from "./services";

const { applications, jobs, organizations, resumes } = schema;

export const openJobsWhere = (): SQL =>
  and(eq(jobs.status, "open"), or(isNull(jobs.validThrough), gte(jobs.validThrough, todayIso(config.timeZone))))!;

export type JobWithOrg = { job: Job; org: Organization };

const jobsWithOrg = () => db().select({ job: jobs, org: organizations }).from(jobs)
  .innerJoin(organizations, eq(organizations.id, jobs.organizationId));

export const latestJobs = (limit = 6): Promise<JobWithOrg[]> =>
  jobsWithOrg().where(openJobsWhere()).orderBy(desc(jobs.publishedAt)).limit(limit);

async function openCities(): Promise<string[]> {
  const rows = await db().selectDistinct({ city: jobs.city }).from(jobs).where(and(openJobsWhere(), ne(jobs.city, "")));
  return rows.map((r) => r.city);
}

const PAGE_SIZE = 20;

export async function jobList(params: { q?: string; type?: string; workplace?: string; page?: string },
  citySlug?: string) {
  const q = (params.q ?? "").trim().slice(0, 100);
  const conditions: SQL[] = [openJobsWhere()];
  let city: string | null = null;
  const cities = await openCities();
  if (citySlug) {
    city = cities.find((c) => slugify(c) === citySlug) ?? null;
    if (!city) return null;
    conditions.push(sql`lower(${jobs.city}) = lower(${city})`);
  }
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    conditions.push(or(ilike(jobs.title, like), ilike(organizations.name, like), ilike(jobs.description, like))!);
  }
  const etype = isChoice(EMPLOYMENT_TYPES, params.type) ? params.type : "";
  if (etype) conditions.push(eq(jobs.employmentType, etype));
  const workplace = isChoice(WORKPLACES, params.workplace) ? params.workplace : "";
  if (workplace) conditions.push(eq(jobs.workplace, workplace));
  const [{ n }] = await db().select({ n: sql<number>`count(*)::int` }).from(jobs)
    .innerJoin(organizations, eq(organizations.id, jobs.organizationId)).where(and(...conditions));
  const numPages = Math.max(1, Math.ceil(n / PAGE_SIZE));
  const requested = Number.parseInt(params.page ?? "1", 10);
  const page = Number.isFinite(requested) ? Math.min(Math.max(requested, 1), numPages) : 1;
  const rows = await jobsWithOrg().where(and(...conditions)).orderBy(desc(jobs.publishedAt))
    .limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE);
  const filtered = Boolean(q || etype || workplace || params.page);
  return { jobs: rows, count: n, page, numPages, q, city, etype, workplace,
    cities: cities.slice(0, 12).map((c) => [c, slugify(c)] as const), noindex: filtered || rows.length === 0 };
}

/** A job page: open and closed jobs are public; drafts only for their own organization. */
export async function jobDetail(slug: string, user: User | null) {
  const [row] = await jobsWithOrg().where(eq(jobs.slug, slug));
  if (!row) return null;
  if (row.job.status === "draft" && !(user && user.organizationId === row.org.id)) return null;
  const similar = await jobsWithOrg().where(and(openJobsWhere(), eq(jobs.organizationId, row.org.id), ne(jobs.id, row.job.id)))
    .limit(4);
  return { ...row, skills: jobDoc(row.job).mustHave.slice(0, 12), isPublic: isPublic(row.job), similar };
}

export async function company(slug: string) {
  const [org] = await db().select().from(organizations).where(eq(organizations.slug, slug));
  if (!org) return null;
  const list = await jobsWithOrg().where(and(openJobsWhere(), eq(jobs.organizationId, org.id))).orderBy(desc(jobs.publishedAt));
  return { org, jobs: list };
}

// ---------------------------------------------------------------------------
// Applying
// ---------------------------------------------------------------------------

export async function savedResumes(user: User | null) {
  if (!user) return [];
  return db().select().from(resumes).where(eq(resumes.ownerId, user.id)).orderBy(desc(resumes.createdAt));
}

export type ApplyOutcome = { status: "done" | "duplicate" | "closed" | "recruiter" } | { status: "invalid"; errors: FormErrors };

export async function apply(job: Job, user: User | null, form: FormData): Promise<ApplyOutcome> {
  if (!isPublic(job)) return { status: "closed" };
  if (isRecruiter(user)) return { status: "recruiter" };
  const errors: FormErrors = {};
  const fullName = str(form, "full_name");
  const email = str(form, "email").toLowerCase();
  const phone = str(form, "phone");
  const coverLetter = str(form, "cover_letter");
  const savedId = str(form, "saved_resume");
  const file = form.get("resume_file");
  const hasFile = file instanceof File && file.size > 0;
  if (!fullName) addError(errors, "full_name", "This field is required.");
  if (fullName.length > 150) addError(errors, "full_name", "Ensure this value has at most 150 characters.");
  if (!email) addError(errors, "email", "This field is required.");
  else if (!EMAIL_RE.test(email) || email.length > 254) addError(errors, "email", "Enter a valid email address.");
  if (phone.length > 32) addError(errors, "phone", "Ensure this value has at most 32 characters.");
  if (coverLetter.length > 5000) addError(errors, "cover_letter", "Ensure this value has at most 5000 characters.");
  if (!checked(form, "consent")) addError(errors, "consent", "This field is required.");
  const saved = await savedResumes(user);
  if (savedId && !saved.some((r) => String(r.id) === savedId)) addError(errors, "saved_resume", "Select a valid choice.");
  if (!hasFile && !savedId) addError(errors, "resume_file", "Attach your resume.");
  if (hasErrors(errors)) return { status: "invalid", errors };

  let resume = savedId ? saved.find((r) => String(r.id) === savedId)! : null;
  if (!resume) {
    try {
      resume = await storeResume(await readUpload(file as File), { ownerId: user?.id ?? null });
    } catch (err) {
      if (err instanceof UploadError) return { status: "invalid", errors: { resume_file: [err.message] } };
      throw err;
    }
  }
  const [app] = await db().insert(applications).values({
    jobId: job.id, resumeId: resume.id, resumeSha256: resume.sha256, candidateId: user?.id ?? null, name: fullName,
    email, phone, coverLetter, source: "applied", consentAt: new Date(),
  }).onConflictDoNothing().returning();
  if (!app) return { status: "duplicate" };
  await enqueueScoring([app.id]);
  return { status: "done" };
}

// ---------------------------------------------------------------------------
// Free ATS resume checker (no sign-up; nothing is stored)
// ---------------------------------------------------------------------------

export const CHECKER_FAQ: [string, string][] = [
  ["What is an ATS resume checker?",
    "Applicant tracking systems (ATS) read your resume before a person does. This free checker reads your " +
    "resume the same way, scores how readable it is, and, if you paste a job description, shows how well " +
    "you match it and what is missing."],
  ["Is my resume stored?", "No. Files checked with the free tool are analysed in memory and are not saved."],
  ["How is the match score calculated?",
    "The score combines must-have skills, how well your experience covers each job requirement (using a " +
    "language model that runs on our own servers), years of relevant experience, education and keyword " +
    "relevance. Every part of the score is shown with the evidence from your resume."],
  ["Which file types are supported?",
    "Text-based PDF, DOCX and TXT, up to 5 MB. Scanned images cannot be read by most ATS software."],
  ["Is it free?", "Yes. The resume checker is free for job seekers, with no sign-up required."],
];

export async function checkResume(file: File | null, jobDescription: string) {
  const jd = jobDescription.trim().slice(0, 30000);
  if (!file || file.size === 0) return { error: "Choose your resume file.", jd };
  let text: string;
  try {
    const upload = await readUpload(file);
    validateUpload(upload);
    text = await extractText(upload.data, upload.name);
  } catch (err) {
    if (err instanceof UploadError || err instanceof ExtractionError) return { error: err.message, jd };
    throw err;
  }
  const doc = parseResume(text);
  const words = jd.split(/\s+/).filter(Boolean).length;
  return {
    jd, filename: file.name, quality: resumeChecks(doc), profile: profileDict(doc),
    result: words >= 15 ? await scoreResume(analyzeJob(jd), doc) : null,
    info: jd && words < 15 ? "The job description was too short to compare. Paste the full text." : undefined,
  };
}

// ---------------------------------------------------------------------------
// Sitemaps
// ---------------------------------------------------------------------------

export async function sitemapData() {
  const open = await db().select({ slug: jobs.slug, updatedAt: jobs.updatedAt, city: jobs.city, orgSlug: organizations.slug })
    .from(jobs).innerJoin(organizations, eq(organizations.id, jobs.organizationId)).where(openJobsWhere())
    .orderBy(desc(jobs.publishedAt)).limit(50000);
  return {
    jobs: open,
    companies: [...new Set(open.map((j) => j.orgSlug))],
    cities: [...new Set(open.map((j) => slugify(j.city)).filter(Boolean))].sort(),
  };
}
