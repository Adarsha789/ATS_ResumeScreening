/** Job helpers: labels, visibility and the engine's view of a job. */
import { analyzeJob, type JobDoc, parseSkillList } from "@/engine";
import { COUNTRIES, label, SALARY_PERIODS } from "@/lib/choices";
import { config } from "@/lib/config";
import { randomString, slugify, thousands, todayIso } from "@/lib/text";
import type { Job, Organization } from "@/db/schema";

export const jobUrl = (job: Pick<Job, "slug">) => `/jobs/${job.slug}/`;
export const companyUrl = (org: Pick<Organization, "slug">) => `/companies/${org.slug}/`;

export function newJobSlug(title: string, orgName: string, city: string): string {
  const base = slugify(`${title} ${orgName} ${city}`).slice(0, 180) || "job";
  return `${base}-${randomString(5)}`;
}

export function isPublic(job: Pick<Job, "status" | "validThrough">, today = todayIso(config.timeZone)): boolean {
  if (job.status !== "open") return false;
  return !job.validThrough || job.validThrough >= today;
}

export function locationLabel(job: Pick<Job, "city" | "country" | "workplace">): string {
  const place = [job.city, label(COUNTRIES, job.country)].filter(Boolean).join(", ");
  if (job.workplace === "remote") return place ? `Remote (${place})` : "Remote";
  if (job.workplace === "hybrid") return `Hybrid · ${place}`;
  return place;
}

export function salaryLabel(job: Pick<Job, "showSalary" | "salaryMin" | "salaryMax" | "salaryCurrency" |
  "salaryPeriod">): string {
  if (!job.showSalary || !(job.salaryMin || job.salaryMax)) return "";
  const [lo, hi] = [job.salaryMin, job.salaryMax];
  const amount = lo && hi ? `${thousands(lo)} - ${thousands(hi)}` : thousands((lo || hi)!) + (lo ? "+" : "");
  return `${job.salaryCurrency} ${amount} ${label(SALARY_PERIODS, job.salaryPeriod)}`;
}

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

/** Engine view of a job: detected requirements, overridden by the recruiter's fields. */
export function jobDoc(job: Pick<Job, "description" | "title" | "mustHave" | "niceToHave" | "minYears" |
  "educationLevel">): JobDoc {
  const doc = analyzeJob(job.description, job.title);
  const must = parseSkillList(job.mustHave);
  const nice = parseSkillList(job.niceToHave);
  if (must.length) doc.mustHave = must;
  if (nice.length || must.length) doc.niceToHave = (nice.length ? nice : doc.niceToHave).filter((s) => !doc.mustHave.includes(s));
  if (job.minYears !== null && job.minYears !== undefined) doc.minYears = Number(job.minYears) || null;
  if (job.educationLevel !== null && job.educationLevel !== undefined) doc.educationLevel = job.educationLevel || null;
  return doc;
}
