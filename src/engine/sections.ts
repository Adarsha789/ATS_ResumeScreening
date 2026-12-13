/** Split resumes and job descriptions into logical sections. */
import { pyRe, pySplit, pyStrip, splitlines } from "./py";
import { fold } from "./text";

export const RESUME_SECTIONS: Record<string, string[]> = {
  summary: ["summary", "professional summary", "profile", "career objective", "objective",
    "about me", "career summary", "personal statement", "executive summary"],
  skills: ["skills", "technical skills", "core skills", "key skills", "skill set", "skillset",
    "competencies", "core competencies", "technologies", "tools", "tools and technologies",
    "tools & technologies", "technical proficiency", "it skills", "computer skills",
    "areas of expertise", "expertise", "tech stack"],
  experience: ["experience", "work experience", "professional experience", "employment history",
    "work history", "employment", "career history", "relevant experience",
    "internship", "internships", "internship experience", "professional background",
    "job experience", "working experience"],
  projects: ["projects", "academic projects", "personal projects", "key projects", "project work",
    "major projects", "selected projects"],
  education: ["education", "academic background", "academic qualification", "academic qualifications",
    "educational qualification", "educational qualifications", "qualifications",
    "education and training", "academics", "academic details", "academic profile"],
  certifications: ["certifications", "certification", "certificates", "licenses",
    "licenses and certifications", "courses", "trainings", "training",
    "training and certifications", "professional development"],
  achievements: ["achievements", "awards", "accomplishments", "honors", "honours",
    "awards and achievements", "extracurricular activities", "activities"],
  languages: ["languages", "language proficiency", "languages known"],
  personal: ["personal details", "personal information", "personal profile", "personal data",
    "declaration", "references", "reference", "hobbies", "interests"],
};

export const JD_SECTIONS: Record<string, string[]> = {
  must: ["requirements", "required skills", "required qualifications", "qualifications",
    "must have", "must-have", "must have skills", "must-have skills", "what you'll need",
    "what you will need", "what we're looking for", "what we are looking for", "who you are",
    "skills required", "required", "minimum qualifications", "basic qualifications",
    "eligibility", "eligibility criteria", "key requirements", "job requirements",
    "skills and qualifications", "skills & qualifications", "you have", "ideal candidate",
    "candidate profile", "desired profile", "job specification", "skills"],
  nice: ["preferred", "preferred skills", "preferred qualifications", "nice to have", "nice-to-have",
    "good to have", "bonus", "bonus points", "bonus points for", "desirable", "plus",
    "added advantage", "it would be great if", "additional skills"],
  resp: ["responsibilities", "key responsibilities", "duties", "job responsibilities", "role",
    "the role", "role overview", "what you'll do", "what you will do", "job description",
    "your responsibilities", "key duties", "about the role", "job duties", "scope of work"],
  other: ["benefits", "perks", "what we offer", "about us", "about the company", "company overview",
    "how to apply", "compensation", "salary", "location", "why join us", "equal opportunity"],
};

function aliasIndex(table: Record<string, string[]>): Map<string, string> {
  const index = new Map<string, string>();
  for (const [key, aliases] of Object.entries(table)) for (const alias of aliases) index.set(alias, key);
  return index;
}

const RESUME_INDEX = aliasIndex(RESUME_SECTIONS);
const JD_INDEX = aliasIndex(JD_SECTIONS);

export interface Line {
  no: number;
  text: string;
  section: string;
}

export class Sectioned {
  constructor(public lines: Line[] = []) {}

  sectionText(...names: string[]): string {
    return this.lines.filter((l) => names.includes(l.section)).map((l) => l.text).join("\n");
  }

  has(name: string): boolean {
    return this.lines.some((l) => l.section === name);
  }

  get found(): string[] {
    const seen: string[] = [];
    for (const l of this.lines) if (!seen.includes(l.section)) seen.push(l.section);
    return seen;
  }
}

const HEAD_CLEAN = pyRe("^[\\s\\-#*>|:=_]+|[\\s\\-#*>|:=_.]+$", "g");
const SPACES = pyRe("\\s+", "g");
const INLINE_HEADING = pyRe("^\\s*([A-Za-z][A-Za-z &'/-]{2,40}?)\\s*[:\\-]\\s+(.+)$");

function headingKey(line: string, index: Map<string, string>): string | null {
  if ([...line].length > 60) return null;
  const raw = line.replace(HEAD_CLEAN, "");
  const candidate = pyStrip(fold(raw)).replace(SPACES, " ");
  if (!candidate || pySplit(candidate).length > 6) return null;
  return index.get(candidate) ?? null;
}

/** Detect "Skills: Python, SQL" style lines: heading plus content on one line. */
function inlineHeading(line: string, index: Map<string, string>): [string, string] | null {
  const m = INLINE_HEADING.exec(line);
  if (!m) return null;
  const key = index.get(pyStrip(fold(m[1])));
  return key ? [key, m[2]] : null;
}

export function splitSections(text: string, kind: "resume" | "jd" = "resume"): Sectioned {
  const index = kind === "resume" ? RESUME_INDEX : JD_INDEX;
  let current = kind === "resume" ? "header" : "intro";
  const out = new Sectioned();
  splitlines(text).forEach((raw, no) => {
    const line = pyStrip(raw);
    if (!line) return;
    const key = headingKey(line, index);
    if (key) {
      current = key;
      return;
    }
    const inline = inlineHeading(line, index);
    if (inline) {
      out.lines.push({ no, text: inline[1], section: inline[0] });
      current = inline[0];
      return;
    }
    out.lines.push({ no, text: line, section: current });
  });
  return out;
}

const NICE_HINT = pyRe(
  "\\b(preferred|nice to have|nice-to-have|good to have|is a plus|a plus|bonus|added advantage|" +
    "advantageous|desirable|optional|would be great|familiarity with)\\b",
  "i",
);
const MUST_HINT = pyRe("\\b(must|required|mandatory|essential|minimum|at least|should have|need to have)\\b", "i");

/** Return "must", "nice", "resp", "other" or "intro" for a job-description line. */
export function classifyJdLine(line: Line): string {
  if (NICE_HINT.test(line.text)) return "nice";
  if (["must", "nice", "resp", "other"].includes(line.section)) {
    if ((line.section === "resp" || line.section === "intro") && MUST_HINT.test(line.text)) return "must";
    return line.section;
  }
  if (MUST_HINT.test(line.text)) return "must";
  return "intro";
}
