/** ATS-readability checks for job seekers (the free resume checker). */
import type { ResumeDoc } from "./documents";
import { fmtG, pyRe, pyRound, pySorted } from "./py";

const ACTION_VERBS = new Set([
  "achieved", "analyzed", "analysed", "built", "created", "delivered", "designed", "developed", "drove",
  "established", "executed", "generated", "grew", "implemented", "improved", "increased", "launched",
  "led", "managed", "negotiated", "optimized", "optimised", "organized", "organised", "planned",
  "reduced", "resolved", "spearheaded", "streamlined", "supervised", "trained", "won", "automated",
  "coordinated", "mentored", "migrated", "prepared", "conducted", "handled", "maintained", "audited",
]);

export interface Check {
  key: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
  weight: number;
}

const check = (key: string, label: string, status: Check["status"], detail: string, weight: number): Check =>
  ({ key, label, status, detail, weight });

const NUMBERS = pyRe("\\d+\\s*(%|percent|x\\b|k\\b|lakh|crore|million|users|clients|" +
  "customers|people|team|npr|rs\\.?|inr|usd|\\$)", "i");
const PERSONAL = pyRe("(?im)^\\s*(religion|caste|marital status|father'?s name|blood group)\\b");

/** Return a 0-100 ATS-readability score and a list of pass/warn/fail checks. */
export function resumeChecks(resume: ResumeDoc): { score: number; checks: Check[] } {
  const checks: Check[] = [];
  const wc = resume.wordCount;
  const found = new Set(resume.sections.found);

  if (wc < 80) {
    checks.push(check("text", "Readable text", "fail",
      `Only ${wc} words could be read. ATS software cannot read scanned images; ` +
      "export your resume as a text PDF or DOCX.", 20));
  } else {
    checks.push(check("text", "Readable text", "pass", `${wc} words extracted.`, 20));
  }

  checks.push(check("email", "Email address", resume.email ? "pass" : "fail",
    resume.email || "No email found. Put it at the top in plain text.", 8));
  checks.push(check("phone", "Phone number", resume.phone ? "pass" : "warn",
    resume.phone || "No phone number found. Include one with country code (e.g. +977).", 5));

  for (const [key, label, weight] of [["experience", "Work experience section", 12],
    ["education", "Education section", 8], ["skills", "Skills section", 10]] as [string, string, number][]) {
    const ok = found.has(key);
    checks.push(check(`section_${key}`, label, ok ? "pass" : key !== "experience" ? "warn" : "fail",
      ok ? "Found." : `No clear '${label.split(" section")[0]}' heading. Use standard headings so ATS can find it.`,
      weight));
  }

  if (resume.experience.method === "timeline") {
    checks.push(check("dates", "Dated work history", "pass",
      `${resume.experience.roles.length} dated role(s), about ${fmtG(resume.experience.years!)} years.`, 10));
  } else {
    checks.push(check("dates", "Dated work history", "warn",
      "Add start and end dates to each role (e.g. Mar 2021 - Present).", 10));
  }

  if (wc >= 300 && wc <= 1100) checks.push(check("length", "Length", "pass", `${wc} words: a good length.`, 6));
  else if (wc > 1100) {
    checks.push(check("length", "Length", "warn",
      `${wc} words. Most recruiters skim; aim for 1-2 pages (400-900 words).`, 6));
  } else {
    checks.push(check("length", "Length", "warn",
      `${wc} words is short. Add results and responsibilities for each role.`, 6));
  }

  const bullets = resume.sections.lines.filter((l) => ["experience", "projects"].includes(l.section)).map((l) => l.text);
  const quantified = bullets.filter((b) => NUMBERS.test(b));
  checks.push(check("numbers", "Measurable results", quantified.length >= 2 ? "pass" : "warn",
    quantified.length >= 2 ? `${quantified.length} line(s) with numbers.`
      : "Add numbers: 'Reduced processing time by 30%', 'Managed a team of 6'.", 9));

  const verbs = new Set<string>();
  for (const b of bullets) {
    for (const w of [...b.toLowerCase()].slice(0, 40).join("").match(/[a-z]+/gu) ?? []) {
      if (ACTION_VERBS.has(w)) verbs.add(w);
    }
  }
  checks.push(check("verbs", "Action verbs", verbs.size >= 3 ? "pass" : "warn",
    verbs.size >= 3 ? `Uses ${pySorted(verbs).slice(0, 6).join(", ")}.`
      : "Start bullets with action verbs: led, built, improved, reduced.", 6));

  const nSkills = resume.skills.size;
  checks.push(check("skills", "Recognisable skills", nSkills >= 6 ? "pass" : "warn",
    nSkills >= 6 ? `${nSkills} skills recognised.` : `Only ${nSkills} skills recognised. Name tools and skills explicitly.`,
    6));

  const personal = PERSONAL.test(resume.text);
  checks.push(check("personal", "No unnecessary personal details", personal ? "warn" : "pass",
    personal ? "Remove religion, caste, marital status and parents' names; they are not needed " +
      "and can invite bias." : "Good.", 0));

  const earned = checks.reduce((s, c) => s + c.weight * (c.status === "pass" ? 1.0 : c.status === "warn" ? 0.5 : 0), 0);
  const possible = checks.reduce((s, c) => s + c.weight, 0) || 1;
  return { score: pyRound(earned / possible * 100), checks };
}
