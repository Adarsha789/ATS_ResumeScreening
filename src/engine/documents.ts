/** Parsed views of a resume and of a job description. */
import {
  EDUCATION_LEVELS, type EducationInfo, type ExperienceInfo, experienceDict, parseEducation, parseExperience,
  requiredEducation, requiredYears,
} from "./experience";
import { pyIsUpper, pyRe, pySorted, pySplit, pyStrip, pyTitle, reEscape, unique } from "./py";
import { classifyJdLine, type Sectioned, splitSections } from "./sections";
import { findSkills, type SkillHit, skillsInText } from "./skills";
import { tokenize, wordCount } from "./text";

export const EMAIL_RE = pyRe("[A-Za-z0-9._%+\\-]+@[A-Za-z0-9\\-]+(?:\\.[A-Za-z0-9\\-]+)*\\.[A-Za-z]{2,}", "g");
export const PHONE_RE = pyRe("(?<![\\w])(\\+?\\d[\\d\\s().\\-]{7,}\\d)(?![\\w])", "g");
export const URL_RE = pyRe("(?:https?://|www\\.)\\S+|(?:linkedin\\.com|github\\.com)/\\S+", "gi");
const NON_DIGIT = pyRe("\\D", "g");
const DATE_RANGE = pyRe("(19|20)\\d{2}\\s*-\\s*(19|20)\\d{2}");

const first = (re: RegExp, text: string) => {
  re.lastIndex = 0;
  const m = re.exec(text);
  re.lastIndex = 0;
  return m;
};

export function extractEmail(text: string): string {
  return first(EMAIL_RE, text)?.[0] ?? "";
}

export function extractPhone(text: string): string {
  let found = "";
  for (const m of text.matchAll(PHONE_RE)) {
    const s = pyStrip(m[1]);
    const digits = s.replace(NON_DIGIT, "");
    if (DATE_RANGE.test(s)) continue; // a date range, not a phone number
    if (digits.length >= 10 && digits.length <= 15) {
      if (s.startsWith("+")) return s;
      found ||= s;
    }
  }
  return found;
}

export function extractLinks(text: string): string[] {
  return unique([...text.matchAll(URL_RE)].map((m) => m[0].replace(/[.,;)]+$/u, ""))).slice(0, 6);
}

const NOT_NAME = pyRe("(resume|curriculum|vitae|\\bcv\\b|@|\\d|www|http|profile|objective|summary)", "i");

export function guessName(doc: Sectioned): string {
  for (const line of doc.lines.slice(0, 6)) {
    const text = pyStrip(line.text);
    const words = pySplit(text);
    if (words.length >= 2 && words.length <= 4 && !NOT_NAME.test(text) && words.every((w) => /^\p{L}/u.test(w))) {
      const upper = words.filter((w) => pyIsUpper([...w][0])).length;
      if (upper >= words.length - 1) return pyIsUpper(text) ? pyTitle(text) : text;
    }
  }
  return "";
}

export interface ResumeDoc {
  text: string;
  sections: Sectioned;
  skills: Map<string, SkillHit>;
  experience: ExperienceInfo;
  education: EducationInfo;
  tokens: string[];
  email: string;
  phone: string;
  name: string;
  links: string[];
  wordCount: number;
}

export function profileDict(doc: ResumeDoc) {
  return {
    name: doc.name, email: doc.email, phone: doc.phone, links: doc.links,
    skills: pySorted(doc.skills.keys()),
    sections: doc.sections.found,
    experience: experienceDict(doc.experience),
    education: { ...doc.education },
    word_count: doc.wordCount,
  };
}

export function parseResume(text: string): ResumeDoc {
  const doc = splitSections(text, "resume");
  return {
    text,
    sections: doc,
    skills: findSkills(doc),
    experience: parseExperience(doc),
    education: parseEducation(doc),
    tokens: tokenize(text),
    email: extractEmail(text),
    phone: extractPhone(text),
    name: guessName(doc),
    links: extractLinks(text),
    wordCount: wordCount(text),
  };
}

/** A job description plus the recruiter's structured requirements. */
export interface JobDoc {
  text: string;
  title: string;
  mustHave: string[];
  niceToHave: string[];
  minYears: number | null;
  educationLevel: number | null;
  lines: [string, string][]; // (text, kind)
  tokens: string[];
}

/** Infer structured requirements from a free-text job description. */
export function analyzeJob(text: string, title = ""): JobDoc {
  const doc = splitSections(text, "jd");
  const classified: [string, string][] = doc.lines.map((line) => [line.text, classifyJdLine(line)]);
  const hasSections = classified.some(([, kind]) => ["must", "nice", "resp"].includes(kind));

  let must: string[] = [];
  let nice: string[] = [];
  for (const [lineText, kind] of classified) {
    const found = skillsInText(lineText);
    if (kind === "nice") nice.push(...found);
    else if (kind === "must" || !hasSections) must.push(...found);
    // Tools named in responsibilities are expected but weigh like nice-to-haves.
    else if (kind === "resp") nice.push(...found);
  }
  const titleSkills = title ? skillsInText(title) : [];
  must = unique([...titleSkills, ...must]);
  nice = unique(nice).filter((s) => !must.includes(s));

  const reqText = classified.filter(([, k]) => ["must", "intro", "resp"].includes(k)).map(([t]) => t).join("\n") || text;
  return {
    text,
    title,
    mustHave: must.slice(0, 20),
    niceToHave: nice.slice(0, 20),
    minYears: requiredYears(reqText) || requiredYears(text),
    educationLevel: requiredEducation(reqText),
    lines: classified,
    // Keyword scoring uses requirement/responsibility lines, not benefits or "about us".
    tokens: tokenize(`${title}\n`.repeat(2) + (hasSections
      ? classified.filter(([, k]) => ["must", "nice", "resp"].includes(k)).map(([t]) => t).join("\n")
      : text)),
  };
}

/** What the job form auto-fills from a pasted description. */
export function jobSuggestions(text: string, title = "") {
  const job = analyzeJob(text, title);
  return {
    must_have: job.mustHave,
    nice_to_have: job.niceToHave,
    min_years: job.minYears,
    education_level: job.educationLevel,
    education_label: EDUCATION_LEVELS[job.educationLevel ?? 0] ?? null,
  };
}

// ---------------------------------------------------------------------------
// Blind screening
// ---------------------------------------------------------------------------

const PERSONAL_LINE = pyRe(
  "^\\s*(date of birth|d\\.?o\\.?b|birth ?date|age|gender|sex|marital status|religion|caste|ethnicity|" +
    "nationality|citizenship(?: no\\.?| number)?|father'?s name|mother'?s name|husband'?s name|" +
    "spouse|blood group|height|weight|permanent address|temporary address|address|passport no)\\b.*$",
  "gim",
);
const GENDER_WORDS = pyRe("\\b(he|she|him|her|his|hers|mr|mrs|male|female)\\b\\.?", "gi");

/**
 * Remove identity and protected attributes for blind screening. South Asian CVs often include
 * date of birth, religion, caste, marital status and parents' names: none of these may
 * influence hiring, so they are removed.
 */
export function redact(text: string, name = ""): string {
  let t = text.replace(PERSONAL_LINE, "[personal detail removed]");
  t = t.replace(EMAIL_RE, "[email]");
  t = t.replace(URL_RE, "[link]");
  t = t.replace(PHONE_RE, (m0, g1: string) => (g1.replace(NON_DIGIT, "").length >= 10 ? "[phone]" : m0));
  if (name) {
    const parts = unique(pySplit(name)).sort((a, b) => b.length - a.length);
    for (const part of parts) {
      if ([...part].length > 1) t = t.replace(pyRe(`\\b${reEscape(part)}\\b`, "gi"), "[name]");
    }
  }
  return t.replace(GENDER_WORDS, "[-]");
}
