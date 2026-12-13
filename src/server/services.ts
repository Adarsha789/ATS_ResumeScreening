/** Glue between the database and the matching engine. */
import { createHash } from "node:crypto";

import { eq } from "drizzle-orm";

import {
  CorpusStats, ExtractionError, extractText, type JobDoc, jobRequirementVectors, type JobVectors, parseResume,
  profileDict, scoreResume, sniffKind,
} from "@/engine";
import { db, schema, type Tx } from "@/db";
import type { Job, Resume } from "@/db/schema";
import { config } from "@/lib/config";

import { jobDoc } from "./jobs";
import { deleteFile, newResumeKey, readFileBytes, saveFile } from "./storage";

const { applications, corpusState, jobs, resumes } = schema;

export class UploadError extends Error {}

const ALLOWED_EXTENSIONS = [".pdf", ".docx", ".txt"];
const CONTENT_TYPES: Record<string, string> = { pdf: "application/pdf", txt: "text/plain",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };

export interface Upload { name: string; data: Uint8Array }

export async function readUpload(file: File): Promise<Upload> {
  return { name: file.name || "resume", data: new Uint8Array(await file.arrayBuffer()) };
}

/** Check an uploaded resume's name, size and content; throws UploadError with a message for the user. */
export function validateUpload(upload: Upload): void {
  const name = upload.name.toLowerCase();
  if (!ALLOWED_EXTENSIONS.some((ext) => name.endsWith(ext))) {
    throw new UploadError(`${upload.name}: only PDF, DOCX or TXT files are accepted.`);
  }
  if (upload.data.length > config.maxUploadMb * 1024 * 1024) {
    throw new UploadError(`${upload.name}: file is larger than ${config.maxUploadMb} MB.`);
  }
  try {
    sniffKind(upload.data, name);
  } catch (err) {
    if (err instanceof ExtractionError) throw new UploadError(`${upload.name}: ${err.message}`);
    throw err;
  }
}

export const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

async function extractInto(data: Uint8Array, name: string) {
  try {
    const text = await extractText(data, name);
    return { text, profile: profileDict(parseResume(text)) as Record<string, unknown>, parseError: "" };
  } catch (err) {
    if (err instanceof ExtractionError) return { text: "", profile: {}, parseError: err.message.slice(0, 255) };
    throw err;
  }
}

export async function storeResume(upload: Upload, opts: { ownerId?: number | null; organizationId?: number | null;
  extract?: boolean }): Promise<Resume> {
  validateUpload(upload);
  const key = newResumeKey(upload.name);
  const kind = sniffKind(upload.data, upload.name.toLowerCase());
  await saveFile(key, upload.data, CONTENT_TYPES[kind]);
  const extracted = opts.extract === false ? {} : await extractInto(upload.data, upload.name);
  const [row] = await db().insert(resumes).values({
    ownerId: opts.ownerId ?? null, organizationId: opts.organizationId ?? null, fileKey: key,
    originalName: upload.name.slice(0, 255), sha256: sha256(upload.data), size: upload.data.length, ...extracted,
  }).returning();
  return row;
}

export async function deleteResume(resume: Resume) {
  await deleteFile(resume.fileKey);
  await db().delete(resumes).where(eq(resumes.id, resume.id));
}

export async function ensureText(resume: Resume): Promise<Resume> {
  if (resume.text || resume.parseError) return resume;
  const extracted = await extractInto(await readFileBytes(resume.fileKey), resume.originalName);
  const [row] = await db().update(resumes).set(extracted).where(eq(resumes.id, resume.id)).returning();
  return row;
}

// ---------------------------------------------------------------------------
// Corpus statistics (stable BM25 IDF)
// ---------------------------------------------------------------------------

export async function corpusStats(): Promise<CorpusStats> {
  const [row] = await db().select().from(corpusState).where(eq(corpusState.id, 1));
  return CorpusStats.fromJSON(row?.data ?? null);
}

export async function addToCorpus(tokens: string[]) {
  await db().transaction(async (tx: Tx) => {
    await tx.insert(corpusState).values({ id: 1, data: {} }).onConflictDoNothing();
    const [row] = await tx.select().from(corpusState).where(eq(corpusState.id, 1)).for("update");
    const stats = CorpusStats.fromJSON(row.data);
    stats.add(tokens);
    await tx.update(corpusState).set({ data: stats.toJSON() as unknown as Record<string, unknown>,
      updatedAt: new Date() }).where(eq(corpusState.id, 1));
  });
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

const JOB_CACHE = new Map<string, Promise<[JobDoc, JobVectors]>>();
const JOB_CACHE_SIZE = 64;

/** Job description analysis and requirement embeddings, cached per job version. */
export function jobEngineInputs(job: Job): Promise<[JobDoc, JobVectors]> {
  const key = `${job.id}:${job.updatedAt.getTime()}`;
  const hit = JOB_CACHE.get(key);
  if (hit) {
    JOB_CACHE.delete(key);
    JOB_CACHE.set(key, hit);
    return hit;
  }
  const doc = jobDoc(job);
  const value = jobRequirementVectors(doc).then((vectors) => [doc, vectors] as [JobDoc, JobVectors]);
  value.catch(() => JOB_CACHE.delete(key));
  JOB_CACHE.set(key, value);
  while (JOB_CACHE.size > JOB_CACHE_SIZE) JOB_CACHE.delete(JOB_CACHE.keys().next().value!);
  return value;
}

/** Score one application and save the result. Failures are stored on the application, never thrown. */
export async function scoreApplication(applicationId: number, { countInCorpus = true } = {}) {
  const [row] = await db().select().from(applications)
    .innerJoin(jobs, eq(jobs.id, applications.jobId)).innerJoin(resumes, eq(resumes.id, applications.resumeId))
    .where(eq(applications.id, applicationId));
  if (!row) return null;
  const app = row.applications;
  await db().update(applications).set({ status: "processing", updatedAt: new Date() }).where(eq(applications.id, app.id));
  let update: Partial<typeof app>;
  try {
    const resume = await ensureText(row.resumes);
    if (resume.parseError) throw new ExtractionError(resume.parseError);
    const resumeDoc = parseResume(resume.text);
    if (countInCorpus && !app.scoredAt) await addToCorpus(resumeDoc.tokens);
    const [doc, vectors] = await jobEngineInputs(row.jobs);
    const weights = Object.keys(row.jobs.weights ?? {}).length ? row.jobs.weights : null;
    const result = await scoreResume(doc, resumeDoc, { stats: await corpusStats(), weights, jobVectors: vectors });
    update = {
      result: result as unknown as Record<string, unknown>, score: result.score, status: "done", error: "",
      scoredAt: new Date(),
      email: app.email || resumeDoc.email.slice(0, 254),
      phone: app.phone || resumeDoc.phone.slice(0, 32),
      name: app.name || resumeDoc.name.slice(0, 150),
    };
  } catch (err) {
    if (err instanceof ExtractionError) update = { status: "failed", error: err.message.slice(0, 255), score: null };
    else {
      console.error(`Scoring failed for application ${app.id}`, err);
      update = { status: "failed", error: "Could not analyse this resume.", score: null };
    }
  }
  const [saved] = await db().update(applications).set({ ...update, updatedAt: new Date() })
    .where(eq(applications.id, app.id)).returning();
  return saved;
}

/** Score a resume against a job without saving anything (candidate "check my match"). */
export async function previewMatch(job: Job, resumeText: string) {
  const [doc, vectors] = await jobEngineInputs(job);
  const weights = Object.keys(job.weights ?? {}).length ? job.weights : null;
  return scoreResume(doc, parseResume(resumeText), { stats: await corpusStats(), weights, jobVectors: vectors });
}
