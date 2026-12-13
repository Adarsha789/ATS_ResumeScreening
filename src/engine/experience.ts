/**
 * Work-history timeline and education parsing.
 *
 * Experience is computed from the date ranges in the resume, merged so overlapping roles
 * are not double-counted. Bikram Sambat (Nepali calendar) years are converted to AD
 * approximately. If no ranges are found, an explicit "5+ years of experience" claim is used
 * as a lower-confidence fallback.
 */
import { pyFloat, pyInt, pyRe, pyRound, pyStrip } from "./py";
import type { Sectioned } from "./sections";

export const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
  september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const MONTH_RE = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");

function datePattern(p: string): string {
  return `(?:(?<![a-z])(?P<${p}mon>${MONTH_RE})\\.?,?\\s*'?(?P<${p}y1>(?:19|20)\\d{2})` +
    `|(?P<${p}mm>0?[1-9]|1[0-2])\\s*[/.\\-]\\s*(?P<${p}y2>(?:19|20)\\d{2})` +
    `|(?P<${p}y3>(?:19|20)\\d{2}))`;
}

const PRESENT = "(?P<present>present|current|currently|now|till date|to date|ongoing|today|till now|continuing)";
const RANGE_RE = pyRe(
  "(?<!\\d)" + datePattern("s_") + "\\s*(?:-|to|till|until|~)\\s*(?:" + datePattern("e_") + "|" + PRESENT +
    ")(?!\\d)",
  "gi",
);
const CLAIM_RE = pyRe(
  "(\\d{1,2}(?:\\.\\d)?)\\s*\\+?\\s*(?:years|yrs|year)\\s*(?:of\\s+)?(?:professional\\s+|work\\s+|industry\\s+|" +
    "hands[\\s-]on\\s+|relevant\\s+|total\\s+)?(?:experience|exp)\\b",
  "gi",
);
export const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15,
};

type YearMonth = [number, number];

let todayOverride: YearMonth | null = null;

/** Fix "today" (year, month) for reproducible tests; null restores the real date. */
export function setToday(value: YearMonth | null): void {
  todayOverride = value;
}

function today(): YearMonth {
  if (todayOverride) return todayOverride;
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1];
}

/** Convert a Bikram Sambat year (e.g. 2078) to AD (approx. -57). */
function toAd(year: number): [number, boolean] {
  const thisYear = today()[0];
  if (year > thisYear + 1 && year >= 2040 && year <= 2100) return [year - 57, true];
  return [year, false];
}

function dateFrom(g: Record<string, string | undefined>, p: string): YearMonth | null {
  if (g[`${p}mon`] && g[`${p}y1`]) return [pyInt(g[`${p}y1`]!), MONTHS[g[`${p}mon`]!.toLowerCase().replace(/\.+$/, "")]];
  if (g[`${p}mm`] && g[`${p}y2`]) return [pyInt(g[`${p}y2`]!), pyInt(g[`${p}mm`]!)];
  // Year only: count from January to January so "2019 - 2021" is 2 years.
  if (g[`${p}y3`]) return [pyInt(g[`${p}y3`]!), 1];
  return null;
}

const after = (a: YearMonth, b: YearMonth) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
const pad2 = (n: number) => String(n).padStart(2, "0");

export interface Role {
  start: YearMonth;
  end: YearMonth;
  months: number;
  line: string;
  bsConverted: boolean;
  block: string; // the role's description: date line plus following bullets
}

export const roleDict = (r: Role) => ({
  start: `${r.start[0]}-${pad2(r.start[1])}`, end: `${r.end[0]}-${pad2(r.end[1])}`,
  months: r.months, line: [...r.line].slice(0, 160).join(""), bs_converted: r.bsConverted,
});

export interface ExperienceInfo {
  years: number | null;
  method: "timeline" | "claim" | "none";
  roles: Role[];
  claimedYears: number | null;
}

export const experienceDict = (e: ExperienceInfo) => ({
  years: e.years, method: e.method, claimed_years: e.claimedYears, roles: e.roles.map(roleDict),
});

/** Find date ranges; each role's block runs until the next dated line. */
export function findRanges(lines: [string, string][]): Role[] {
  const now = today();
  const roles: Role[] = [];
  let prevText = "";
  for (const [text] of lines) {
    const foundHere: Role[] = [];
    for (const m of text.matchAll(RANGE_RE)) {
      const g = m.groups ?? {};
      let start = dateFrom(g, "s_");
      if (!start) continue;
      let end: YearMonth | null;
      if (g.present) end = [...now];
      else {
        end = dateFrom(g, "e_");
        if (!end) continue;
      }
      const [sy, conv1] = toAd(start[0]);
      const [ey, conv2] = toAd(end[0]);
      start = [sy, start[1]];
      end = [ey, end[1]];
      if (after(end, now)) end = [...now];
      const months = (end[0] - start[0]) * 12 + (end[1] - start[1]);
      if (start[0] < 1970 || months < 0 || months > 50 * 12) continue;
      foundHere.push({ start, end, months: Math.max(months, 1), line: text, bsConverted: conv1 || conv2,
        block: pyStrip(`${prevText}\n${text}`) });
    }
    if (foundHere.length) roles.push(...foundHere);
    else if (roles.length) roles[roles.length - 1].block += `\n${text}`;
    prevText = foundHere.length ? "" : text;
  }
  return roles;
}

export function mergedMonths(roles: Role[]): number {
  const spans = roles
    .map((r) => [r.start[0] * 12 + r.start[1], r.end[0] * 12 + r.end[1]] as [number, number])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let total = 0;
  let cur: [number, number] | null = null;
  for (const [s, e] of spans) {
    if (cur === null) cur = [s, e];
    else if (s <= cur[1]) cur[1] = Math.max(cur[1], e);
    else {
      total += cur[1] - cur[0];
      cur = [s, e];
    }
  }
  if (cur) total += cur[1] - cur[0];
  return total;
}

export function parseExperience(doc: Sectioned): ExperienceInfo {
  let expLines: [string, string][] = doc.lines.filter((l) => l.section === "experience").map((l) => [l.text, l.section]);
  if (!expLines.length) {
    // No experience heading: use everything except education/certification lines.
    expLines = doc.lines
      .filter((l) => !["education", "certifications", "personal", "achievements"].includes(l.section))
      .map((l) => [l.text, l.section]);
  }
  const roles = findRanges(expLines);
  const claims = doc.lines.flatMap((l) => [...l.text.matchAll(CLAIM_RE)].map((m) => pyFloat(m[1])));
  const claimed = claims.length ? Math.max(...claims) : null;
  if (roles.length) return { years: pyRound(mergedMonths(roles) / 12, 1), method: "timeline", roles, claimedYears: claimed };
  if (claimed !== null) return { years: claimed, method: "claim", roles: [], claimedYears: claimed };
  return { years: null, method: "none", roles: [], claimedYears: null };
}

const REQ_YEARS = [
  pyRe("(\\d{1,2})\\s*(?:\\+|plus)?\\s*(?:-|to|–)\\s*(\\d{1,2})\\s*\\+?\\s*(?:years|yrs)", "i"),
  pyRe("(?:minimum|min\\.?|at least|atleast|over|more than)\\s*(?:of\\s*)?(\\d{1,2})\\s*\\+?\\s*(?:years|yrs)", "i"),
  pyRe("(\\d{1,2})\\s*\\+?\\s*(?:years|yrs)(?:'|’)?\\s*(?:of\\s+)?(?:[\\w-]+\\s+){0,4}?(?:experience|exp)\\b", "i"),
  pyRe("\\b(" + Object.keys(WORD_NUMBERS).join("|") + ")\\s*\\+?\\s*(?:years|yrs)", "i"),
];

/** Minimum years of experience a job description asks for. */
export function requiredYears(text: string): number | null {
  for (const rx of REQ_YEARS) {
    const m = rx.exec(text);
    if (!m) continue;
    const raw = m[1].toLowerCase();
    const value = WORD_NUMBERS[raw] ?? pyFloat(raw);
    if (value > 0 && value <= 30) return value;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Education
// ---------------------------------------------------------------------------

export const EDUCATION_LEVELS: Record<number, string> = {
  0: "Not specified",
  1: "Secondary (SEE/SLC/10th)",
  2: "Higher secondary (+2/12th/A-levels)",
  3: "Diploma",
  4: "Bachelor's degree",
  5: "Master's degree",
  6: "Doctorate",
};

const EDU_RES: [number, RegExp][] = ([
  [6, "\\b(ph\\.?\\s?d|doctorate|doctor of philosophy|d\\.?\\s?phil)\\b"],
  [5, "\\b(master'?s?|m\\.?\\s?sc|m\\.?\\s?tech|m\\.?\\s?e\\.|mba|m\\.?\\s?b\\.?\\s?s\\.?|mca|m\\.?\\s?a\\.|m\\.?\\s?com|" +
    "m\\.?\\s?phil|m\\.?\\s?ed|mph|llm|post[\\s-]?graduate|pgdm)\\b"],
  [4, "\\b(bachelor'?s?|b\\.?\\s?sc|b\\.?\\s?tech|b\\.?\\s?e\\.?|b\\.?\\s?eng|bba|bbs|bbm|bca|bim|bit|b\\.?\\s?a\\.|" +
    "b\\.?\\s?com|b\\.?\\s?ed|bsc\\.?\\s?csit|csit|mbbs|bds|llb|b\\.?\\s?arch|b\\.?\\s?pharm|undergraduate|" +
    "graduate degree|graduation)\\b"],
  [3, "\\b(diploma|ctevt|polytechnic)\\b"],
  [2, "(\\+2|\\b(higher secondary|hseb|neb|intermediate|12th|xii|a[\\s-]levels?|isc|hsc|pcl)\\b)"],
  [1, "\\b(see|slc|secondary school|10th|matriculation|matric|o[\\s-]levels?|ssc|school leaving)\\b"],
] as [number, string][]).map(([lvl, rx]) => [lvl, pyRe(rx, "i")]);

export interface EducationInfo {
  level: number;
  label: string;
  evidence: string;
}

export function educationLevel(textLines: string[]): EducationInfo {
  let best: [number, string] = [0, ""];
  for (const line of textLines) {
    for (const [lvl, rx] of EDU_RES) {
      if (lvl <= best[0]) break;
      if (rx.test(line)) {
        best = [lvl, [...line].slice(0, 160).join("")];
        break;
      }
    }
  }
  return { level: best[0], label: EDUCATION_LEVELS[best[0]], evidence: best[1] };
}

export function parseEducation(doc: Sectioned): EducationInfo {
  const info = educationLevel(doc.lines.filter((l) => l.section === "education").map((l) => l.text));
  if (info.level === 0) {
    return educationLevel(doc.lines.filter((l) => !["experience", "projects"].includes(l.section)).map((l) => l.text));
  }
  return info;
}

/** Lowest education level a job description asks for ("Bachelor's or Master's" -> Bachelor's). */
export function requiredEducation(text: string): number | null {
  const found = EDU_RES.filter(([lvl, rx]) => lvl >= 3 && rx.test(text)).map(([lvl]) => lvl);
  return found.length ? Math.min(...found) : null;
}

export function cleanYears(value: unknown): number | null {
  const v = typeof value === "number" ? value : Number(pyStrip(String(value ?? "")) || NaN);
  return Number.isFinite(v) && v > 0 ? v : null;
}
