/** Production hardening (ported from tests/test_hardening.py). */
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { mockClient } from "aws-sdk-client-mock";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { db, schema } from "@/db";
import { proxy } from "@/proxy";
import {
  createSession, createUser, markOtpVerified, requestPasswordReset, resetPassword, SESSION_COOKIE, sessionFromToken,
} from "@/server/accounts";
import { adminSignIn } from "@/server/admin";
import { uploadResumes } from "@/server/ats";
import { CliError, createStaff, enrollTotp } from "@/server/cli";
import { clientIp } from "@/server/clientIp";
import { health } from "@/server/health";
import { outbox } from "@/server/mail";
import { scrubEvent, sentryOptions } from "@/server/sentry";
import { storeResume } from "@/server/services";
import { contentDisposition, s3Client } from "@/server/storage";
import { currentStep, totpCode, verifyTotp } from "@/server/totp";
import { GET as download } from "@/app/files/resume/[pk]/route";
import { POST as stage } from "@/app/app/candidates/[pk]/stage/route";
import { GET as exportCsvRoute } from "@/app/app/jobs/[pk]/export.csv/route";

import { form, fixture, recruiterSetup, upload, useTestDb } from "./helpers";

useTestDb();

/** The public RFC 6238 test secret ("12345678901234567890" in base32), not a credential. */
const RFC6238_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // gitleaks:allow

const withEnv = (vars: Record<string, string | undefined>) => {
  const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  return () => { for (const [k, v] of Object.entries(before)) if (v === undefined) delete process.env[k]; else process.env[k] = v; };
};
let restore: (() => void) | null = null;
afterEach(() => { restore?.(); restore = null; vi.restoreAllMocks(); });

const request = (path: string, token: string | null, init: RequestInit = {}) => {
  const headers = new Headers(init.headers);
  if (token) headers.set("cookie", `${SESSION_COOKIE}=${token}`);
  return new Request(`http://localhost:3000${path}`, { ...init, headers });
};
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) });

describe("client IP", () => {
  const ip = (headers: Record<string, string>) => clientIp(new Headers(headers), "10.0.0.2");

  it("one proxy takes the right-most entry", () => {
    restore = withEnv({ TRUST_CLOUDFLARE: undefined, TRUSTED_PROXY_COUNT: undefined });
    expect(ip({ "x-forwarded-for": "6.6.6.6, 203.0.113.7" })).toBe("203.0.113.7");
    expect(ip({ "x-forwarded-for": "203.0.113.7" })).toBe("203.0.113.7");
    expect(ip({})).toBe("10.0.0.2");
    expect(ip({ "x-forwarded-for": " , " })).toBe("10.0.0.2");
    expect(ip({ "cf-connecting-ip": "6.6.6.6" })).toBe("10.0.0.2");
  });

  it("two proxies, zero proxies, Cloudflare", () => {
    restore = withEnv({ TRUSTED_PROXY_COUNT: "2" });
    expect(ip({ "x-forwarded-for": "6.6.6.6, 203.0.113.7, 172.18.0.5" })).toBe("203.0.113.7");
    expect(ip({ "x-forwarded-for": "203.0.113.7" })).toBe("10.0.0.2");
    process.env.TRUSTED_PROXY_COUNT = "0";
    expect(ip({ "x-forwarded-for": "6.6.6.6" })).toBe("10.0.0.2");
    process.env.TRUST_CLOUDFLARE = "1";
    expect(ip({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "6.6.6.6" })).toBe("203.0.113.7");
    expect(ip({ "x-forwarded-for": "6.6.6.6" })).toBe("10.0.0.2");
  });
});

describe("resume storage and downloads", () => {
  it("local disk: owner downloads, others get 404", async () => {
    const owner = await createUser({ email: "seeker@example.com", password: "S3cure-pass!" });
    const other = await createUser({ email: "other@example.com", password: "S3cure-pass!" });
    const resume = await storeResume(upload("resume_strong.txt", "cv.txt"), { ownerId: owner.id });
    const r = await download(request(`/files/resume/${resume.id}/`, await createSession(owner.id)), ctx({ pk: String(resume.id) }));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="cv.txt"');
    expect(await r.text()).toBe(fixture("resume_strong.txt"));
    const denied = await download(request(`/files/resume/${resume.id}/`, await createSession(other.id)), ctx({ pk: String(resume.id) }));
    expect(denied.status).toBe(404);
    const anon = await download(request(`/files/resume/${resume.id}/`, null), ctx({ pk: String(resume.id) }));
    expect([anon.status, anon.headers.get("location")]).toEqual([303, `/accounts/login/?next=${encodeURIComponent(`/files/resume/${resume.id}/`)}`]);
  });

  it("content disposition matches Django for odd names", () => {
    expect(contentDisposition('My "CV".pdf')).toBe('attachment; filename="My \\"CV\\".pdf"');
    expect(contentDisposition("सीभी.pdf")).toBe("attachment; filename*=utf-8''%E0%A4%B8%E0%A5%80%E0%A4%AD%E0%A5%80.pdf");
  });

  it("S3: private upload under the prefix, signed redirect after the permission check", async () => {
    restore = withEnv({ AWS_STORAGE_BUCKET_NAME: "ats-test-media", AWS_S3_REGION_NAME: "ap-southeast-2",
      AWS_ACCESS_KEY_ID: "testing", AWS_SECRET_ACCESS_KEY: "testing" });
    const s3 = mockClient(s3Client() as unknown as S3Client);
    s3.on(PutObjectCommand).resolves({});
    const owner = await createUser({ email: "seeker@example.com", password: "S3cure-pass!" });
    const resume = await storeResume(upload("resume_strong.txt", "My CV.txt"), { ownerId: owner.id });
    const put = s3.commandCalls(PutObjectCommand)[0].args[0].input;
    expect(put.Bucket).toBe("ats-test-media");
    expect(put.Key).toBe(`media/${resume.fileKey}`);
    expect(put.ACL).toBeUndefined();
    expect(resume.fileKey).toMatch(/^resumes\/\d{4}\/\d{2}\/[0-9a-f]{32}\.txt$/);
    expect(resume.text).toBeTruthy();
    const r = await download(request(`/files/resume/${resume.id}/`, await createSession(owner.id)), ctx({ pk: String(resume.id) }));
    expect(r.status).toBe(302);
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    const url = new URL(r.headers.get("location")!);
    expect(url.hostname).toBe("ats-test-media.s3.ap-southeast-2.amazonaws.com");
    expect(url.pathname).toBe(`/media/${resume.fileKey}`);
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(url.searchParams.get("X-Amz-Signature")).toBeTruthy();
    expect(url.searchParams.get("response-content-disposition")).toBe('attachment; filename="My CV.txt"');
    expect(s3.commandCalls(GetObjectCommand)).toHaveLength(0); // presigned, not proxied
    s3.restore();
  });
});

describe("route handlers", () => {
  it("stage change over fetch, cross-site posts refused, blind download needs reveal", async () => {
    restore = withEnv({ SITE_URL: "http://localhost:3000" });
    const { org, recruiter } = await recruiterSetup();
    const [job] = await db().insert(schema.jobs).values({ organizationId: org.id, title: "Dev", slug: "dev-x",
      description: fixture("jd_backend.txt"), status: "open" }).returning();
    await uploadResumes(recruiter, job.id, [upload("resume_strong.txt")]);
    const [app] = await db().select().from(schema.applications);
    const token = await createSession(recruiter.id);
    const post = (headers: Record<string, string>) => stage(request(`/app/candidates/${app.id}/stage/`, token,
      { method: "POST", body: new URLSearchParams({ stage: "shortlisted" }), headers }), ctx({ pk: String(app.id) }));
    expect((await post({ origin: "https://evil.example" })).status).toBe(403);
    const ok = await post({ origin: "http://localhost:3000", "x-requested-with": "fetch" });
    expect(await ok.json()).toEqual({ ok: true, stage: "Shortlisted" });
    const bad = await stage(request(`/app/candidates/${app.id}/stage/`, token, { method: "POST",
      body: new URLSearchParams({ stage: "fired" }), headers: { origin: "http://localhost:3000" } }), ctx({ pk: String(app.id) }));
    expect(bad.status).toBe(400);

    const csv = await exportCsvRoute(request(`/app/jobs/${job.id}/export.csv`, token), ctx({ pk: String(job.id) }));
    expect(csv.headers.get("content-type")).toContain("text/csv");
    expect(await csv.text()).toContain("Sita Sharma");

    await db().update(schema.organizations).set({ blindScreening: true }).where(eq(schema.organizations.id, org.id));
    const hidden = await download(request(`/files/resume/${app.resumeId}/`, token), ctx({ pk: String(app.resumeId) }));
    expect(hidden.status).toBe(403);
    const shown = await download(request(`/files/resume/${app.resumeId}/?reveal=1`, token), ctx({ pk: String(app.resumeId) }));
    expect(shown.status).toBe(200);
  });
});

describe("proxy", () => {
  const run = (path: string, init?: ConstructorParameters<typeof NextRequest>[1]) => proxy(new NextRequest(`http://localhost:3000${path}`, init));

  it("adds trailing slashes except for files and /healthz", () => {
    const r = run("/jobs?q=x");
    expect([r.status, r.headers.get("location")]).toEqual([308, "http://localhost:3000/jobs/?q=x"]);
    expect(run("/healthz").status).toBe(200);
    expect(run("/robots.txt").status).toBe(200);
  });

  it("serves the admin only under ADMIN_URL", () => {
    restore = withEnv({ ADMIN_URL: "manage-7f3k9/" });
    expect(run("/manage-7f3k9/").headers.get("x-middleware-rewrite")).toBe("http://localhost:3000/x-admin/");
    expect(run("/x-admin/").status).toBe(404);
    expect(run("/admin/").headers.get("x-middleware-rewrite")).toBeNull();
  });

  it("sets a CSP nonce and hands over flash messages once", () => {
    const r = run("/", { headers: { cookie: "flash=abc" } });
    expect(r.headers.get("content-security-policy")).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(r.headers.get("x-middleware-request-x-flash")).toBe("abc");
    expect(r.headers.get("set-cookie")).toContain("flash=;");
  });
});

describe("Sentry", () => {
  it("is off without a DSN", () => {
    restore = withEnv({ SENTRY_DSN: undefined });
    expect(sentryOptions()).toBeNull();
  });

  it("sends no personal data", () => {
    restore = withEnv({ SENTRY_DSN: "https://key@o0.ingest.sentry.io/1", SENTRY_ENVIRONMENT: "staging", SENTRY_TRACES_SAMPLE_RATE: "0.1" });
    const o = sentryOptions()!;
    expect([o.environment, o.tracesSampleRate, o.sendDefaultPii, o.includeLocalVariables]).toEqual(["staging", 0.1, false, false]);
    const event = scrubEvent({ type: undefined, user: { email: "a@b.c", ip_address: "1.2.3.4" }, extra: { resume: "text" },
      request: { url: "https://x/jobs/?q=secret", method: "POST", data: "body", cookies: { sid: "x" }, query_string: "q=secret",
        headers: { "User-Agent": "ua", Cookie: "sid=x", Authorization: "b" } } });
    expect(event.user).toBeUndefined();
    expect(event.extra).toBeUndefined();
    expect(event.request).toEqual({ method: "POST", url: "https://x/jobs/", headers: { "User-Agent": "ua" } });
  });
});

describe("admin two-factor sign-in", () => {
  it("TOTP matches the RFC 6238 test vector", () => {
    // RFC 6238 SHA-1 secret "12345678901234567890" at T=59s -> 94287082 (last 6 digits).
    expect(totpCode(RFC6238_SECRET, Math.floor(59 / 30))).toBe("287082");
  });

  it("needs password and a fresh code; codes cannot be replayed", async () => {
    await createStaff("admin@example.com", "S3cure-pass!");
    const url = await enrollTotp("ADMIN@example.com");
    const secret = new URL(url).searchParams.get("secret")!;
    expect(url).toContain("issuer=IQ%20Hire");
    expect(await adminSignIn("admin@example.com", "S3cure-pass!", "")).toBeNull();
    expect(await adminSignIn("admin@example.com", "wrong", totpCode(secret))).toBeNull();
    const wrong = String((Number(totpCode(secret)) + 1) % 1_000_000).padStart(6, "0");
    expect(await adminSignIn("admin@example.com", "S3cure-pass!", wrong)).toBeNull();
    const code = totpCode(secret);
    expect(await adminSignIn("admin@example.com", "S3cure-pass!", code)).not.toBeNull();
    expect(await adminSignIn("admin@example.com", "S3cure-pass!", code)).toBeNull(); // replay
    expect(verifyTotp(secret, totpCode(secret, currentStep() + 1), 0)).toBe(currentStep() + 1); // one step of drift
  });

  it("non-staff cannot sign in to the admin even with a device", async () => {
    const user = await createUser({ email: "seeker@example.com", password: "S3cure-pass!" });
    await db().insert(schema.totpDevices).values({ userId: user.id, name: "x", secret: RFC6238_SECRET });
    expect(await adminSignIn("seeker@example.com", "S3cure-pass!", totpCode(RFC6238_SECRET))).toBeNull();
  });

  it("enroll refuses non-staff, unknown users and duplicates without --replace", async () => {
    await createUser({ email: "seeker@example.com", password: "S3cure-pass!" });
    await expect(enrollTotp("seeker@example.com")).rejects.toThrow("not a staff user");
    await expect(enrollTotp("nobody@example.com")).rejects.toThrow("No user");
    await createStaff("admin@example.com", "S3cure-pass!");
    await enrollTotp("admin@example.com");
    await expect(enrollTotp("admin@example.com")).rejects.toThrow("--replace");
    await enrollTotp("admin@example.com", { replace: true });
    expect(await db().select().from(schema.totpDevices)).toHaveLength(1);
    await expect(createStaff("x@example.com", "short")).rejects.toThrow(CliError);
  });

  it("sessions track the second factor", async () => {
    const user = await createUser({ email: "admin@example.com", password: "S3cure-pass!", isStaff: true });
    const token = await createSession(user.id);
    expect((await sessionFromToken(token))!.otpVerified).toBe(false);
    await markOtpVerified(token);
    expect((await sessionFromToken(token))!.otpVerified).toBe(true);
    await db().update(schema.users).set({ isActive: false }).where(eq(schema.users.id, user.id));
    expect(await sessionFromToken(token)).toBeNull();
  });
});

describe("password reset", () => {
  it("emails a branded one-time link and signs out other sessions", async () => {
    const user = await createUser({ email: "seeker@example.com", password: "S3cure-pass!" });
    const old = await createSession(user.id);
    outbox.length = 0;
    await requestPasswordReset("nobody@example.com");
    expect(outbox).toHaveLength(0);
    await requestPasswordReset("Seeker@example.com", "https://hire.example.com");
    expect(outbox).toHaveLength(1);
    expect(outbox[0].subject).toBe("Reset your IQ Hire password");
    expect(outbox[0].text.trim().split("\n").pop()).toBe("IQ Hire, by Unreal IQ Solutions");
    const token = outbox[0].text.match(/https:\/\/hire\.example\.com\/accounts\/reset\/([\w-]+)\//)![1];
    expect((await resetPassword(token, form({ new_password1: "New-secure-77", new_password2: "nope" }))).ok).toBe(false);
    expect((await resetPassword(token, form({ new_password1: "New-secure-77", new_password2: "New-secure-77" }))).ok).toBe(true);
    expect((await resetPassword(token, form({ new_password1: "New-secure-78", new_password2: "New-secure-78" }))).ok).toBe(false);
    expect(await sessionFromToken(old)).toBeNull();
  });
});

describe("health check", () => {
  it("database ok, Redis skipped without REDIS_URL", async () => {
    restore = withEnv({ IMAGE_TAG: undefined });
    expect(await health()).toEqual({ status: 200, body: { ok: true, version: "unknown", db: "ok", redis: "skipped" } });
  });

  it("reports the running git sha from IMAGE_TAG", async () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";
    restore = withEnv({ IMAGE_TAG: sha });
    expect((await health()).body.version).toBe(sha);
  });

  it("Redis down is a 503", async () => {
    restore = withEnv({ REDIS_URL: "redis://127.0.0.1:1/0", IMAGE_TAG: undefined });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await health()).toEqual({ status: 503, body: { ok: false, version: "unknown", db: "ok", redis: "error" } });
  });
});
