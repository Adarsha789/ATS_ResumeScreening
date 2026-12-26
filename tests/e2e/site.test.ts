/**
 * End to end against a running server (`npm run test:e2e` starts one): the main flows of tests/test_web.py over
 * HTTP, with forms submitted like a browser without JavaScript.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { closeDb, db, initDb, schema } from "@/db";
import { createStaff, enrollTotp } from "@/server/cli";
import { totpCode } from "@/server/totp";

import { BASE, Browser, text } from "./client";

const FIX = join(import.meta.dirname, "..", "fixtures");
const fixture = (name: string) => readFileSync(join(FIX, name), "utf8");
const resumeFile = (name: string, as = name.replace("resume_", "")) => new File([readFileSync(join(FIX, name))], as, { type: "text/plain" });
const run = Date.now().toString(36);

beforeAll(async () => { await initDb(); });
afterAll(async () => { await closeDb(); });

describe("public site", () => {
  it("pages render with branding, canonical links and security headers", async () => {
    const b = new Browser();
    for (const path of ["/", "/ats-resume-checker/", "/jobs/", "/for-employers/", "/pricing/", "/how-scoring-works/", "/about/",
      "/privacy/", "/terms/", "/for-job-seekers/"]) {
      const page = await b.get(path);
      expect(page.status, path).toBe(200);
      expect(page.html, path).toContain("Unreal IQ Solutions");
      expect(page.html, path).toContain(`<link rel="canonical" href="`);
      expect(page.headers.get("x-frame-options")).toBe("DENY");
      expect(page.headers.get("content-security-policy")).toContain("'strict-dynamic'");
    }
    const home = await b.get("/");
    expect(home.html.match(/<span class="logo-mark" aria-hidden="true">IQ<\/span>/g)).toHaveLength(2);
    expect(home.html).toContain("<small>by Unreal IQ Solutions</small>");
    // scripts/e2e.sh sets IMAGE_TAG, as .env does on the server.
    expect(JSON.parse((await b.get("/healthz")).html)).toEqual(
      { ok: true, version: process.env.IMAGE_TAG ?? "unknown", db: "ok", redis: "skipped" });
    const robots = await b.get("/robots.txt");
    expect(robots.html).toContain("Disallow: /app/");
    expect(robots.html).toContain("Sitemap:");
    expect((await b.get("/sitemap.xml")).html).toContain("/sitemap-jobs.xml");
    expect((await b.get("/no-such-page/")).status).toBe(404);
  });

  it("resume checker reads a resume and scores it against a pasted job", async () => {
    const b = new Browser();
    const page = await b.get("/ats-resume-checker/");
    const done = await b.submit(page, "job_description", { resume: resumeFile("resume_strong.txt"), job_description: fixture("jd_backend.txt") });
    expect(done.status).toBe(200);
    expect(text(done.html)).toContain("ATS readability");
    expect(text(done.html)).toContain("Strong match");
    const bad = await b.submit(page, "job_description", { resume: new File([new Uint8Array([0x4d, 0x5a])], "cv.exe"), job_description: "" });
    expect(text(bad.html)).toContain("only PDF, DOCX or TXT");
  });
});

describe("hiring flow", () => {
  const recruiter = new Browser();
  const email = `hr-${run}@paynepal.test`;
  let jobId = 0;
  let jobSlug = "";

  it("employer signs up, which creates the company", async () => {
    const page = await recruiter.get("/accounts/signup/?type=recruiter");
    const done = await recruiter.submit(page, "company_name", { account_type: "recruiter", full_name: "HR Lead", email,
      company_name: `PayNepal ${run}`, password: "Very-secure-42", accept_terms: "on" });
    expect(done.url).toBe(`${BASE}/app/`);
    expect(text(done.html)).toContain(`PayNepal ${run}`);
    expect(text(done.html)).toContain("Welcome, HR!");
    const again = await recruiter.get("/app/");
    expect(text(again.html)).not.toContain("Welcome, HR!"); // flash messages show once
  });

  it("shows form errors without losing input", async () => {
    const b = new Browser();
    const page = await b.get("/accounts/signup/");
    const out = await b.submit(page, "company_name", { account_type: "candidate", full_name: "Sita", email: "not-an-email",
      password: "12345678", accept_terms: "on" });
    expect(out.status).toBe(200);
    expect(text(out.html)).toContain("Enter a valid email address.");
    expect(text(out.html)).toContain("This password is entirely numeric.");
    expect(out.html).toContain('value="Sita"');
  });

  it("creates an open job", async () => {
    const page = await recruiter.get("/app/jobs/new/");
    const done = await recruiter.submit(page, "salary_currency", { title: "Senior Backend Developer", description: fixture("jd_backend.txt"),
      city: "Kathmandu", country: "NP", employment_type: "FULL_TIME", workplace: "onsite", status: "open", salary_min: "150000",
      salary_max: "250000", salary_currency: "NPR", salary_period: "MONTH", show_salary: "on" });
    expect(done.url).toMatch(/\/app\/jobs\/\d+\/$/);
    jobId = Number(done.url.match(/jobs\/(\d+)/)![1]);
    expect(text(done.html)).toContain("Job created. It is live on your careers page.");
    const [job] = await db().select().from(schema.jobs).where(eq(schema.jobs.id, jobId));
    jobSlug = job.slug;
  });

  it("uploads resumes in bulk, ranks them and skips duplicates", async () => {
    const page = await recruiter.get(`/app/jobs/${jobId}/`);
    const done = await recruiter.submit(page, 'name="files"', { files: [resumeFile("resume_strong.txt"), resumeFile("resume_medium.txt"),
      resumeFile("resume_weak.txt"), resumeFile("resume_strong.txt", "again.txt")] });
    const body = text(done.html);
    expect(body).toContain("3 resume(s) added.");
    expect(body).toContain("1 duplicate resume(s) skipped");
    const names = [...done.html.matchAll(/class="row-link" href="\/app\/candidates\/(\d+)\/">([^<]+)</g)];
    expect(names.map((m) => m[2])[0]).toBe("Sita Sharma");
    const detail = await recruiter.get(`/app/candidates/${names[0][1]}/`);
    expect(text(detail.html)).toContain("Must-have skills");
    expect(text(detail.html)).toContain("Reduced PostgreSQL query latency");
    const note = await recruiter.submit(detail, 'name="body"', { body: "Strong on payments" });
    expect(text(note.html)).toContain("Strong on payments");
    const moved = await recruiter.submit(detail, 'name="back"', { stage: "shortlisted" });
    expect(text(moved.html)).toContain("Moved to Shortlisted.");
    expect(text(moved.html)).toContain("HR Lead moved to Shortlisted");
    const csv = await recruiter.get(`/app/jobs/${jobId}/export.csv`);
    expect(csv.html.split("\r\n")[1]).toMatch(/^1,Sita Sharma,/);
  });

  it("edits the job and its scoring weights", async () => {
    const edit = await recruiter.get(`/app/jobs/${jobId}/edit/`);
    const saved = await recruiter.submit(edit, "salary_currency", { title: "Senior Backend Developer", show_salary: "on" });
    expect(saved.url).toBe(`${BASE}/app/jobs/${jobId}/`);
    expect(text(saved.html)).toContain("Job saved.");
    const weights = await recruiter.get(`/app/jobs/${jobId}/weights/`);
    const refused = await recruiter.submit(weights, 'name="keywords"', { must_have: "0", requirements: "0", experience: "0",
      nice_to_have: "0", keywords: "0", education: "0" });
    expect(text(refused.html)).toContain("At least one weight must be above zero.");
    const ok = await recruiter.submit(weights, 'name="keywords"', { must_have: "50" });
    expect(ok.url).toBe(`${BASE}/app/jobs/${jobId}/`);
    expect(text(ok.html)).toContain("Scoring weights saved.");
  });

  it("job page carries Google for Jobs markup; guests apply once", async () => {
    const guest = new Browser();
    const page = await guest.get(`/jobs/${jobSlug}/`);
    const blocks = [...page.html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const posting = blocks.find((b) => b["@type"] === "JobPosting");
    expect(posting.title).toBe("Senior Backend Developer");
    expect(posting.baseSalary.currency).toBe("NPR");
    expect((await guest.get("/sitemap-jobs.xml")).html).toContain(jobSlug);
    expect(text((await guest.get("/jobs/in/kathmandu/")).html)).toContain("Jobs in Kathmandu");
    const form = await guest.get(`/jobs/${jobSlug}/apply/`);
    const fields = { full_name: "Hari Prasad", email: `hari-${run}@mail.test`, consent: "on", resume_file: resumeFile("resume_dev_tables.txt") };
    expect(text((await guest.submit(form, "resume_file", fields)).html)).toContain("Application sent");
    const again = await guest.submit(form, "resume_file", { ...fields, resume_file: resumeFile("resume_dev_tables.txt") });
    expect(text(again.html)).toContain("You have already applied to this job with this resume.");
    const pipeline = await recruiter.get(`/app/jobs/${jobId}/`);
    expect(text(pipeline.html)).toContain("Hari");
  });

  it("blind screening hides identity until revealed", async () => {
    const settings = await recruiter.get("/accounts/settings/");
    const saved = await recruiter.submit(settings, "o-blind_screening", { "o-blind_screening": "on" });
    expect(text(saved.html)).toContain("Settings saved.");
    const pipeline = await recruiter.get(`/app/jobs/${jobId}/`);
    expect(text(pipeline.html)).not.toContain("Ram Bahadur");
    const ids = [...pipeline.html.matchAll(/href="\/app\/candidates\/(\d+)\/"/g)].map((m) => m[1]);
    for (const id of ids) {
      const page = await recruiter.get(`/app/candidates/${id}/`);
      expect(page.html).not.toContain("ram.thapa@example.com");
      expect(page.html).not.toContain("Hindu");
    }
  });

  it("other companies and job seekers are kept out", async () => {
    const intruder = new Browser();
    const page = await intruder.get("/accounts/signup/");
    await intruder.submit(page, "company_name", { account_type: "recruiter", full_name: "X", email: `x-${run}@other.test`,
      company_name: "Other Co", password: "Very-secure-42", accept_terms: "on" });
    expect((await intruder.get(`/app/jobs/${jobId}/`)).status).toBe(404);
    const [app] = await db().select().from(schema.applications).where(eq(schema.applications.jobId, jobId)).limit(1);
    expect((await intruder.get(`/app/candidates/${app.id}/`)).status).toBe(404);
    expect((await intruder.get(`/files/resume/${app.resumeId}/`)).status).toBe(404);
    const seeker = new Browser();
    await seeker.submit(await seeker.get("/accounts/signup/"), "company_name", { account_type: "candidate", full_name: "Sita Sharma",
      email: `sita-${run}@mail.test`, password: "Very-secure-42", accept_terms: "on" });
    expect((await seeker.get("/app/")).status).toBe(403);
  });

  it("job seeker saves a resume, checks the match privately, applies with it", async () => {
    const seeker = new Browser();
    await seeker.submit(await seeker.get("/accounts/signup/"), "company_name", { account_type: "candidate", full_name: "Gita",
      email: `gita-${run}@mail.test`, password: "Very-secure-42", accept_terms: "on" });
    const home = await seeker.get("/me/");
    expect(text((await seeker.submit(home, 'name="file"', { file: resumeFile("resume_marketing.txt") })).html)).toContain("Resume saved.");
    const before = (await db().select().from(schema.applications).where(eq(schema.applications.jobId, jobId))).length;
    const match = await seeker.get(`/jobs/${jobSlug}/match/`);
    expect(text(match.html)).toContain("Your match for Senior Backend Developer");
    expect((await db().select().from(schema.applications).where(eq(schema.applications.jobId, jobId))).length).toBe(before);
    const form = await seeker.get(`/jobs/${jobSlug}/apply/`);
    const savedId = form.html.match(/<option value="(\d+)">marketing\.txt<\/option>/)![1];
    expect(text((await seeker.submit(form, "saved_resume", { saved_resume: savedId, consent: "on" })).html)).toContain("Application sent");
    expect(text((await seeker.get("/me/")).html)).toContain("Senior Backend Developer");
  });

  it("logs in and out; login is rate limited", async () => {
    const b = new Browser();
    const login = await b.get("/accounts/login/");
    expect((await b.submit(login, 'name="password"', { email, password: "Very-secure-42" })).url).toBe(`${BASE}/app/`);
    const out = await b.submit(await b.get("/app/"), "Log out", {});
    expect(out.url).toBe(`${BASE}/`);
    expect((await b.get("/app/")).url).toContain("/accounts/login/?next=");
    let last = login;
    for (let i = 0; i < 9; i++) last = await b.submit(login, 'name="password"', { email: `nobody-${run}@x.test`, password: "wrong" });
    expect(text(last.html)).toContain("Too many login attempts");
  });
});

describe("admin", () => {
  it("needs password and an authenticator code", async () => {
    const email = `admin-${run}@example.com`;
    await createStaff(email, "S3cure-admin-pass");
    const secret = new URL(await enrollTotp(email)).searchParams.get("secret")!;
    const b = new Browser();
    const adminPath = `/${(process.env.ADMIN_URL ?? "admin").replace(/^\/+|\/+$/g, "")}/`;
    expect((await b.get(adminPath)).url).toBe(`${BASE}${adminPath}login/`);
    const login = await b.get(`${adminPath}login/`);
    const refused = await b.submit(login, 'name="code"', { email, password: "S3cure-admin-pass", code: "000000" });
    expect(text(refused.html)).toContain("Email, password or authenticator code is incorrect.");
    const ok = await b.submit(login, 'name="code"', { email, password: "S3cure-admin-pass", code: totpCode(secret) });
    expect(ok.url).toBe(`${BASE}${adminPath}`);
    expect(text((await b.get(`${adminPath}users/`)).html)).toContain(email);
    expect((await b.get("/x-admin/")).status).toBe(404);
  });
});
