/** Choice lists shared by forms, pages and the scorer glue. */
import { EDUCATION_LEVELS } from "@/engine";

export type Choices = readonly (readonly [string, string])[];

export const CURRENCIES: Choices = [["NPR", "NPR"], ["INR", "INR"], ["BDT", "BDT"], ["PKR", "PKR"], ["LKR", "LKR"],
  ["USD", "USD"]];
export const COUNTRIES: Choices = [["NP", "Nepal"], ["IN", "India"], ["BD", "Bangladesh"], ["PK", "Pakistan"],
  ["LK", "Sri Lanka"], ["BT", "Bhutan"], ["MV", "Maldives"], ["AE", "United Arab Emirates"], ["US", "United States"],
  ["GB", "United Kingdom"], ["AU", "Australia"]];
// Values follow schema.org JobPosting employmentType (Google for Jobs).
export const EMPLOYMENT_TYPES: Choices = [["FULL_TIME", "Full-time"], ["PART_TIME", "Part-time"],
  ["CONTRACTOR", "Contract"], ["TEMPORARY", "Temporary"], ["INTERN", "Internship"], ["VOLUNTEER", "Volunteer"]];
export const WORKPLACES: Choices = [["onsite", "On-site"], ["hybrid", "Hybrid"], ["remote", "Remote"]];
export const SALARY_PERIODS: Choices = [["MONTH", "per month"], ["YEAR", "per year"], ["HOUR", "per hour"]];
export const JOB_STATUSES: Choices = [["draft", "Draft"], ["open", "Open"], ["closed", "Closed"]];
export const STAGES: Choices = [["new", "New"], ["screening", "Screening"], ["shortlisted", "Shortlisted"],
  ["interview", "Interview"], ["offer", "Offer"], ["hired", "Hired"], ["rejected", "Rejected"]];
export const APP_STATUSES: Choices = [["pending", "Queued"], ["processing", "Analysing"], ["done", "Scored"],
  ["failed", "Failed"]];
export const SOURCES: Choices = [["applied", "Applied"], ["uploaded", "Uploaded by team"]];
export const ACCOUNT_TYPES: Choices = [["candidate", "Job seeker"], ["recruiter", "Employer / recruiter"]];
export const EDUCATION_CHOICES: Choices = Object.entries(EDUCATION_LEVELS)
  .filter(([k]) => Number(k) >= 2).map(([k, v]) => [k, v] as const);

export const label = (choices: Choices, key: string | null | undefined) =>
  choices.find(([k]) => k === key)?.[1] ?? (key ?? "");
export const isChoice = (choices: Choices, key: unknown): key is string =>
  typeof key === "string" && choices.some(([k]) => k === key);
