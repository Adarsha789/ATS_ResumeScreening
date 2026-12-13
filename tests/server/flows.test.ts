/** Recruiter, candidate and public flows (ported from tests/test_web.py), against an in-memory Postgres. */
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { db, schema } from "@/db";
import type { Job, User } from "@/db/schema";
import {
  analyzeDescription, applicationDetail, candidateHome, candidateMatch, candidateUpload, createJob, dashboard,
  downloadableResume, exportCsv, Forbidden, moveStage, NotFound, orgApplication, pipeline, saveWeights, updateJob,
  uploadResumes,
} from "@/server/ats";
import { authenticate, createOrganization, createUser, signup } from "@/server/accounts";
import { hitLimit } from "@/server/ratelimit";
import { apply, checkResume, jobDetail, jobList, sitemapData } from "@/server/web";

import { file, fixture, form, recruiterSetup, upload, useTestDb } from "./helpers";

useTestDb();

async function openJob(user: User, extra: Record<string, string> = {}): Promise<Job> {
  const { job, errors } = await createJob(user, form({
    title: "Senior Backend Developer", description: fixture("jd_backend.txt"), city: "Kathmandu", country: "NP",
    employment_type: "FULL_TIME", workplace: "onsite", status: "open", salary_min: "150000", salary_max: "250000",
    salary_currency: "NPR", salary_period: "MONTH", show_salary: "on", ...extra,
  }));
  expect(errors).toEqual({});
  return job!;
}

const apps = (jobId: number) => db().select().from(schema.applications).where(eq(schema.applications.jobId, jobId));

describe("accounts", () => {
  const signupForm = (extra: Record<string, string>) => form({ account_type: "candidate", full_name: "Sita Sharma",
    email: "sita@mail.test", password: "Very-secure-42", accept_terms: "on", ...extra });

  it("recruiter signup creates an organization", async () => {
    const { user, errors } = await signup(signupForm({ account_type: "recruiter", full_name: "Asha Rai",
      email: "Asha@Acme.test", company_name: "Acme Nepal" }));
    expect(errors).toEqual({});
    expect(user!.email).toBe("asha@acme.test");
    expect(user!.orgRole).toBe("owner");
    const [org] = await db().select().from(schema.organizations).where(eq(schema.organizations.id, user!.organizationId!));
    expect(org.name).toBe("Acme Nepal");
    expect(org.slug).toBe("acme-nepal");
  });

  it("rejects duplicate emails, weak passwords and missing company names", async () => {
    await signup(signupForm({}));
    expect((await signup(signupForm({}))).errors.email).toEqual(["An account with this email already exists. Log in instead."]);
    const weak = await signup(signupForm({ email: "x@mail.test", password: "12345678" }));
    expect(weak.errors.password).toContain("This password is entirely numeric.");
    expect(weak.errors.password).toContain("This password is too common.");
    expect((await signup(signupForm({ email: "y@mail.test", account_type: "recruiter" }))).errors.company_name)
      .toEqual(["Enter your company name."]);
  });

  it("authenticates by email and password", async () => {
    await signup(signupForm({}));
    expect(await authenticate("SITA@mail.test", "Very-secure-42")).not.toBeNull();
    expect(await authenticate("sita@mail.test", "wrong")).toBeNull();
    expect(await authenticate("nobody@mail.test", "Very-secure-42")).toBeNull();
  });

  it("rate limits after the limit", async () => {
    for (let i = 0; i < 8; i++) expect(await hitLimit("login:1.2.3.4:a@b.c", { limit: 8, window: 900 })).toBe(false);
    expect(await hitLimit("login:1.2.3.4:a@b.c", { limit: 8, window: 900 })).toBe(true);
    expect(await hitLimit("login:5.6.7.8:a@b.c", { limit: 8, window: 900 })).toBe(false);
  });
});

describe("recruiter workflow", () => {
  it("bulk upload scores, ranks and skips duplicates", async () => {
    const { recruiter } = await recruiterSetup();
    const job = await openJob(recruiter);
    const out = await uploadResumes(recruiter, job.id, [upload("resume_strong.txt"), upload("resume_medium.txt"),
      upload("resume_weak.txt"), upload("resume_strong.txt", "copy.txt")]);
    expect(out).toEqual({ created: 3, skipped: 1, errors: [] });
    const rows = (await apps(job.id)).sort((a, b) => b.score! - a.score!);
    expect(rows.every((a) => a.status === "done")).toBe(true);
    expect(rows[0].name).toBe("Sita Sharma");
    expect(rows[0].score!).toBeGreaterThan(rows[1].score!);
    const page = await pipeline(recruiter, job.id, {});
    expect(page.applications.map((a) => a.name)[0]).toBe("Sita Sharma");
    expect(page.total).toBe(3);
    const detail = await applicationDetail(recruiter, rows[0].id, false);
    expect(detail.result.breakdown).toBeTruthy();
    expect(detail.resumeText).toContain("Reduced PostgreSQL query latency");
    expect(detail.rank).toBe(1);
    expect(detail.nextId).toBe(rows[1].id);
  });

  it("rejects unsupported files with a message", async () => {
    const { recruiter } = await recruiterSetup();
    const job = await openJob(recruiter);
    const out = await uploadResumes(recruiter, job.id, [{ name: "cv.exe", data: new Uint8Array([0x4d, 0x5a]) }]);
    expect(out.errors).toEqual(["cv.exe: only PDF, DOCX or TXT files are accepted."]);
  });

  it("logs stage changes", async () => {
    const { recruiter } = await recruiterSetup();
    const job = await openJob(recruiter);
    await uploadResumes(recruiter, job.id, [upload("resume_strong.txt")]);
    const [app] = await apps(job.id);
    expect(await moveStage(recruiter, app.id, "shortlisted")).toBe("Shortlisted");
    const events = await db().select().from(schema.stageEvents);
    expect(events.map((e) => [e.fromStage, e.toStage, e.actorId])).toEqual([["new", "shortlisted", recruiter.id]]);
    const d = await applicationDetail(recruiter, app.id, false);
    expect(d.events[0].actor).toBe("HR Lead");
  });

  it("blind screening hides identity", async () => {
    const { org, recruiter } = await recruiterSetup();
    await db().update(schema.organizations).set({ blindScreening: true }).where(eq(schema.organizations.id, org.id));
    const job = await openJob(recruiter);
    await uploadResumes(recruiter, job.id, [upload("resume_medium.txt")]);
    const [app] = await apps(job.id);
    const page = JSON.stringify(await pipeline(recruiter, job.id, {}));
    expect(page).not.toContain("Ram Bahadur");
    expect(page).toContain("Candidate 00001");
    const detail = JSON.stringify(await applicationDetail(recruiter, app.id, false));
    expect(detail).not.toContain("ram.thapa@example.com");
    expect(detail).not.toContain("Hindu");
    expect(JSON.stringify((await dashboard(recruiter)).recent)).not.toContain("Ram Bahadur");
    expect((await exportCsv(recruiter, job.id)).csv).not.toContain("ram.thapa@example.com");
    await expect(downloadableResume(recruiter, app.resumeId, false)).rejects.toThrow(Forbidden);
    expect((await downloadableResume(recruiter, app.resumeId, true)).id).toBe(app.resumeId);
    expect(JSON.stringify(await applicationDetail(recruiter, app.id, true))).toContain("ram.thapa@example.com");
  });

  it("other tenants cannot see candidates", async () => {
    const { recruiter } = await recruiterSetup();
    const job = await openJob(recruiter);
    await uploadResumes(recruiter, job.id, [upload("resume_strong.txt")]);
    const [app] = await apps(job.id);
    const other = await createOrganization({ name: "Other Co" });
    const intruder = await createUser({ email: "x@other.test", password: "S3cure-pass!", accountType: "recruiter",
      organizationId: other.id });
    await expect(applicationDetail(intruder, app.id, false)).rejects.toThrow(NotFound);
    await expect(orgApplication(intruder, app.id)).rejects.toThrow(NotFound);
    await expect(pipeline(intruder, job.id, {})).rejects.toThrow(NotFound);
    await expect(moveStage(intruder, app.id, "hired")).rejects.toThrow(NotFound);
    await expect(exportCsv(intruder, job.id)).rejects.toThrow(NotFound);
    await expect(downloadableResume(intruder, app.resumeId, true)).rejects.toThrow(NotFound);
  });

  it("candidates cannot use recruiter features", async () => {
    const cand = await createUser({ email: "c@mail.test", password: "S3cure-pass!" });
    await expect(dashboard(cand)).rejects.toThrow(Forbidden);
  });

  it("detects requirements from a description", () => {
    const out = analyzeDescription(fixture("jd_backend.txt"), "Backend Developer");
    expect(out.ok && out.must_have).toContain("Django");
    expect(out.ok && out.min_years).toBe(3);
    expect(analyzeDescription("too short", "")).toEqual({ ok: false, error: "Paste a longer job description first." });
  });

  it("editing requirements re-scores candidates", async () => {
    const { recruiter } = await recruiterSetup();
    const job = await openJob(recruiter);
    await uploadResumes(recruiter, job.id, [upload("resume_weak.txt")]);
    const [before] = await apps(job.id);
    const out = await updateJob(recruiter, job.id, form({ title: "Accountant", employment_type: "FULL_TIME", workplace: "onsite",
      city: "Kathmandu", country: "NP", description: "We need an accountant.\nRequirements\n- Tally and VAT filing\n" +
        "- Knowledge of NFRS and financial statements", must_have: "Tally, Taxation, NFRS", salary_currency: "NPR",
      salary_period: "MONTH", status: "open" }));
    expect(out.rescored).toBe(true);
    const [after] = await apps(job.id);
    expect(after.score!).toBeGreaterThan(before.score!);
  });

  it("validates the job form", async () => {
    const { recruiter } = await recruiterSetup();
    const { errors } = await createJob(recruiter, form({ title: "", description: "x", salary_min: "5", salary_max: "1", status: "nope" }));
    expect(errors.title).toEqual(["This field is required."]);
    expect(errors.salary_max).toEqual(["Maximum must be at least the minimum."]);
    expect(errors.status).toEqual(["Select a valid choice."]);
  });

  it("weights can switch a component off; all zero is refused", async () => {
    const { recruiter } = await recruiterSetup();
    const job = await openJob(recruiter);
    await uploadResumes(recruiter, job.id, [upload("resume_strong.txt")]);
    const zero = { must_have: "0", requirements: "0", experience: "0", nice_to_have: "0", keywords: "0", education: "0" };
    expect((await saveWeights(recruiter, job.id, form(zero))).__all__).toEqual(["At least one weight must be above zero."]);
    expect(await saveWeights(recruiter, job.id, form({ ...zero, must_have: "35", requirements: "25" }))).toEqual({});
    const [app] = await apps(job.id);
    expect((app.result.breakdown as { key: string }[]).map((b) => b.key)).toEqual(["must_have", "requirements"]);
  });

  it("exports CSV ranked by score", async () => {
    const { recruiter } = await recruiterSetup();
    const job = await openJob(recruiter);
    await uploadResumes(recruiter, job.id, [upload("resume_weak.txt"), upload("resume_strong.txt")]);
    const { filename, csv } = await exportCsv(recruiter, job.id);
    expect(filename).toBe(`${job.slug}-candidates.csv`);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("Rank,Candidate,Email,Phone,Score,Match,Must-haves,Experience (yrs),Stage,Source,Applied");
    expect(lines[1]).toMatch(/^1,Sita Sharma,/);
    expect(lines).toHaveLength(3);
  });
});

describe("public site and candidates", () => {
  it("guest applies once; the recruiter sees it", async () => {
    const { recruiter } = await recruiterSetup();
    const job = await openJob(recruiter);
    const fields = { full_name: "Sita Sharma", email: "Sita@mail.test", consent: "on" };
    expect(await apply(job, null, form({ ...fields, resume_file: file("resume_strong.txt") }))).toEqual({ status: "done" });
    const [app] = await apps(job.id);
    expect(app.status).toBe("done");
    expect(app.email).toBe("sita@mail.test");
    expect(app.consentAt).not.toBeNull();
    expect(await apply(job, null, form({ ...fields, resume_file: file("resume_strong.txt") }))).toEqual({ status: "duplicate" });
    expect(await apps(job.id)).toHaveLength(1);
    const missing = await apply(job, null, form({ full_name: "A" }));
    expect(missing.status === "invalid" && missing.errors).toMatchObject({ resume_file: ["Attach your resume."],
      consent: ["This field is required."], email: ["This field is required."] });
  });

  it("recruiters cannot apply and closed jobs refuse applications", async () => {
    const { recruiter } = await recruiterSetup();
    const job = await openJob(recruiter);
    expect(await apply(job, recruiter, form({}))).toEqual({ status: "recruiter" });
    expect(await apply({ ...job, status: "closed" }, null, form({}))).toEqual({ status: "closed" });
    expect(await apply({ ...job, validThrough: "2000-01-01" }, null, form({}))).toEqual({ status: "closed" });
  });

  it("match preview stores nothing; apply with a saved resume", async () => {
    const { recruiter } = await recruiterSetup();
    const job = await openJob(recruiter);
    const cand = await createUser({ email: "sita@mail.test", password: "S3cure-pass!", fullName: "Sita Sharma" });
    const resume = await candidateUpload(cand, upload("resume_strong.txt"));
    expect(resume.isDefault).toBe(true);
    expect((await candidateUpload(cand, upload("resume_medium.txt"))).isDefault).toBe(false);
    const preview = await candidateMatch(cand, job.slug);
    expect(preview!.result.band).toBe("strong");
    expect(preview!.resume.id).toBe(resume.id);
    expect(await apps(job.id)).toHaveLength(0);
    expect(await apply(job, cand, form({ full_name: "Sita Sharma", email: "sita@mail.test", saved_resume: String(resume.id),
      consent: "on" }))).toEqual({ status: "done" });
    const [app] = await apps(job.id);
    expect(app.candidateId).toBe(cand.id);
    expect((await candidateHome(cand)).applications[0].job.title).toBe("Senior Backend Developer");
    // Someone else's saved resume cannot be used.
    const other = await createUser({ email: "o@mail.test", password: "S3cure-pass!" });
    const theft = await apply(job, other, form({ full_name: "O", email: "o@mail.test", saved_resume: String(resume.id), consent: "on" }));
    expect(theft.status).toBe("invalid");
    expect((await downloadableResume(cand, resume.id, false)).id).toBe(resume.id);
    await expect(downloadableResume(other, resume.id, false)).rejects.toThrow(NotFound);
  });

  it("drafts are visible only to their own organization", async () => {
    const { recruiter } = await recruiterSetup();
    const job = await openJob(recruiter, { status: "draft" });
    expect(await jobDetail(job.slug, null)).toBeNull();
    expect((await jobDetail(job.slug, recruiter))!.isPublic).toBe(false);
    expect((await jobList({}))!.count).toBe(0);
  });

  it("job board filters, city pages and sitemaps", async () => {
    const { recruiter } = await recruiterSetup();
    const job = await openJob(recruiter);
    expect((await jobList({ q: "backend" }))!.count).toBe(1);
    expect((await jobList({ q: "nurse" }))!.count).toBe(0);
    expect((await jobList({ type: "INTERN" }))!.count).toBe(0);
    expect((await jobList({}, "kathmandu"))!.city).toBe("Kathmandu");
    expect(await jobList({}, "pokhara")).toBeNull();
    const map = await sitemapData();
    expect(map.jobs.map((j) => j.slug)).toEqual([job.slug]);
    expect(map.cities).toEqual(["kathmandu"]);
    expect(map.companies).toEqual(["paynepal"]);
  });

  it("resume checker reports readability and a match", async () => {
    const out = await checkResume(file("resume_strong.txt"), fixture("jd_backend.txt"));
    expect("quality" in out && out.quality!.score).toBeGreaterThan(50);
    expect("result" in out && out.result!.band_label).toBe("Strong match");
    const bad = await checkResume(new File([new Uint8Array([0x4d, 0x5a, 0x90, 0])], "cv.exe"), "");
    expect("error" in bad && bad.error).toContain("only PDF, DOCX or TXT");
    const short = await checkResume(file("resume_strong.txt"), "too short");
    expect("info" in short && short.info).toContain("too short");
  });
});
