/**
 * Hybrid, explainable resume-to-job scoring.
 *
 * Score (0-100) = weighted mean of the components below. A component the job does not use
 * (no must-haves, no minimum years...) is dropped and the remaining weights renormalised.
 *
 *   must_have     skills the job requires; credit depends on where the evidence is
 *   requirements  each requirement line matched to resume evidence (semantic embeddings)
 *   experience    years from the merged work timeline vs. the job's minimum
 *   nice_to_have  preferred skills
 *   keywords      BM25 coverage of the job's informative terms (stable corpus IDF)
 *   education     highest education level vs. the job's minimum
 *
 * Name, gender, age, photo, religion, caste, marital status and institution names are never
 * used by any component.
 */
import { type JobDoc, profileDict, type ResumeDoc } from "./documents";
import { EDUCATION_LEVELS, experienceDict, mergedMonths } from "./experience";
import { bm25Coverage, CorpusStats, queryTerms } from "./lexical";
import { fmtG, pyRe, pyRound, reEscape } from "./py";
import { chunkResume, embed, matchRequirements, requirementLines, type Vectors } from "./semantic";
import { impliedBy, SECTION_STRENGTH, skillsInText, taxonomy } from "./skills";
import { fold, tokenize } from "./text";

export const ENGINE_VERSION = "hybrid-2026.12";

export const DEFAULT_WEIGHTS: Record<string, number> = {
  must_have: 35,
  requirements: 25,
  experience: 15,
  nice_to_have: 8,
  keywords: 12,
  education: 5,
};
export const LABELS: Record<string, string> = {
  must_have: "Must-have skills",
  requirements: "Job requirements",
  experience: "Experience",
  nice_to_have: "Nice-to-have skills",
  keywords: "Keyword relevance",
  education: "Education",
};
const KIND_WEIGHT: Record<string, number> = { must: 1.0, resp: 0.7, nice: 0.5 };
export const IMPLIED_CREDIT = 0.5;

export function band(score: number): [string, string] {
  if (score >= 75) return ["strong", "Strong match"];
  if (score >= 60) return ["good", "Good match"];
  if (score >= 40) return ["partial", "Partial match"];
  return ["low", "Low match"];
}

interface SkillCredit {
  skill: string;
  credit: number;
  status: "matched" | "listed" | "implied" | "missing";
  evidence: string;
  section: string;
  via: string;
}

const creditDict = (c: SkillCredit) => ({
  skill: c.skill, credit: pyRound(c.credit, 2), status: c.status, evidence: c.evidence, section: c.section, via: c.via,
});

function creditSkills(wanted: string[], resume: ResumeDoc): SkillCredit[] {
  const implied = impliedBy(resume.skills.keys());
  const foldedText = fold(resume.text);
  const tax = taxonomy();
  const out: SkillCredit[] = [];
  for (const name of wanted) {
    const hit = resume.skills.get(name);
    if (hit) {
      const strength = SECTION_STRENGTH[hit.section] ?? 0.75;
      const status = ["experience", "projects", "summary", "certifications", "achievements"].includes(hit.section)
        ? "matched" : "listed";
      out.push({ skill: name, credit: status === "listed" ? strength : 1.0, status, evidence: hit.evidence,
        section: hit.section, via: "" });
      continue;
    }
    const via = implied.get(name);
    if (via !== undefined) {
      out.push({ skill: name, credit: IMPLIED_CREDIT, status: "implied", evidence: "", section: "", via });
      continue;
    }
    if (!tax.has(fold(name))) {
      // A recruiter-entered skill outside the taxonomy: plain text search.
      const m = pyRe(`(?<![a-z0-9])${reEscape(fold(name))}(?![a-z0-9])`).exec(foldedText);
      if (m) {
        const lo = Math.max(0, m.index - 60);
        out.push({ skill: name, credit: 0.9, status: "matched",
          evidence: resume.text.slice(lo, m.index + m[0].length + 60).replaceAll("\n", " "), section: "", via: "" });
        continue;
      }
    }
    out.push({ skill: name, credit: 0.0, status: "missing", evidence: "", section: "", via: "" });
  }
  return out;
}

export type JobVectors = [[string, string][], Vectors | null];

/** Embed a job's requirement lines once; reuse for every resume in a batch. */
export async function jobRequirementVectors(job: JobDoc): Promise<JobVectors> {
  const reqs = requirementLines(job.lines);
  return [reqs, reqs.length ? await embed(reqs.map(([r]) => r)) : null];
}

interface Component {
  score: number;
  summary: string;
  method?: string;
}

export interface ScoreOptions {
  stats?: CorpusStats | null;
  weights?: Record<string, number> | null;
  jobVectors?: JobVectors | null;
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

export async function scoreResume(job: JobDoc, resume: ResumeDoc, options: ScoreOptions = {}) {
  const stats = options.stats ?? new CorpusStats();
  const weights = { ...DEFAULT_WEIGHTS, ...(options.weights ?? {}) };
  const components: Record<string, Component> = {};
  const strengths: string[] = [];
  const gaps: string[] = [];
  const tips: string[] = [];

  // 1. Must-have skills --------------------------------------------------
  const must = creditSkills(job.mustHave, resume);
  if (must.length) {
    const s = sum(must.map((c) => c.credit)) / must.length;
    const met = must.filter((c) => c.status === "matched" || c.status === "listed");
    const missing = must.filter((c) => c.status === "missing");
    const implied = must.filter((c) => c.status === "implied");
    components.must_have = { score: s, summary: `${met.length} of ${must.length} must-have skills found` +
      (implied.length ? `, ${implied.length} partially (related skill)` : "") };
    if (met.length) {
      strengths.push("Has " + met.slice(0, 6).map((c) => c.skill).join(", ") + (met.length > 6 ? " and more" : ""));
    }
    if (missing.length) {
      gaps.push("Missing must-have: " + missing.map((c) => c.skill).join(", "));
      tips.push("If you have used " + missing.slice(0, 4).map((c) => c.skill).join(", ") +
        ", say so in an experience bullet with a concrete result.");
    }
    for (const c of implied) gaps.push(`${c.skill} not mentioned; ${c.via} suggests related knowledge`);
    const listed = must.filter((c) => c.status === "listed");
    if (listed.length) {
      tips.push("These appear only in your skills list; show where you used them: " +
        listed.slice(0, 5).map((c) => c.skill).join(", ") + ".");
    }
  }

  // 2. Requirement lines (semantic) ----------------------------------------
  const chunks = chunkResume(resume.sections.lines.map((l) => [l.text, l.section]));
  const [reqs, reqVecs] = options.jobVectors ?? await jobRequirementVectors(job);
  const [reqMatches, method] = await matchRequirements(reqs, chunks, reqVecs);
  if (reqMatches.length) {
    const totalW = sum(reqMatches.map((m) => KIND_WEIGHT[m.kind] ?? 0.5));
    const s = sum(reqMatches.map((m) => m.score * (KIND_WEIGHT[m.kind] ?? 0.5))) / totalW;
    const covered = reqMatches.filter((m) => m.score >= 0.5).length;
    components.requirements = { score: s, method,
      summary: `${covered} of ${reqMatches.length} job requirements clearly covered` };
    const weak = reqMatches.filter((m) => m.score < 0.3 && m.kind === "must");
    if (weak.length) gaps.push(`${weak.length} stated requirement(s) have little supporting evidence`);
  }

  // 3. Experience ------------------------------------------------------------
  const exp = resume.experience;
  let relevantYears: number | null = null;
  if (exp.roles.length) {
    const wanted = new Set([...job.mustHave, ...job.niceToHave]);
    const titleTerms = new Set(tokenize(job.title));
    const relevant = exp.roles.filter((r) => skillsInText(r.block).some((s) => wanted.has(s)) ||
      (titleTerms.size > 0 && tokenize(r.block).some((t) => titleTerms.has(t))));
    relevantYears = pyRound(mergedMonths(relevant) / 12, 1);
  }
  if (job.minYears) {
    const need = fmtG(job.minYears);
    let s: number;
    let summary: string;
    if (exp.years === null) {
      s = 0.3;
      summary = `Job asks for ${need}+ years; no dated work history found`;
      gaps.push("Work history has no dates, so experience could not be measured");
      tips.push("Add start and end dates (e.g. Jan 2021 - Present) to each role.");
    } else if (relevantYears !== null) {
      // Relevant years count fully; other experience counts for a quarter.
      const effective = relevantYears + 0.25 * Math.max(0.0, exp.years - relevantYears);
      s = Math.min(1.0, effective / job.minYears);
      summary = `${fmtG(relevantYears)} relevant years (${fmtG(exp.years)} total, from dated roles) vs ${need}+ required`;
      if (relevantYears >= job.minYears) {
        strengths.push(`${fmtG(relevantYears)} years of relevant experience (needs ${need}+)`);
      } else if (exp.years >= job.minYears) {
        gaps.push(`${fmtG(exp.years)} years of experience, but only ${fmtG(relevantYears)} in roles ` +
          "using this job's skills");
      } else {
        gaps.push(`${fmtG(exp.years)} years of experience; job asks for ${need}+`);
      }
    } else {
      s = Math.min(1.0, exp.years / job.minYears) * 0.85; // stated, not evidenced by dates
      summary = `${fmtG(exp.years)} years as stated in the resume vs ${need}+ required`;
      (exp.years >= job.minYears ? strengths : gaps).push(
        `States ${fmtG(exp.years)} years of experience (job asks for ${need}+)`);
    }
    components.experience = { score: s, summary };
  }

  // 4. Nice-to-have ----------------------------------------------------------
  const nice = creditSkills(job.niceToHave, resume);
  if (nice.length) {
    const s = sum(nice.map((c) => c.credit)) / nice.length;
    const got = nice.filter((c) => c.status !== "missing");
    components.nice_to_have = { score: s, summary: `${got.length} of ${nice.length} preferred skills found` };
    if (got.length) strengths.push("Bonus skills: " + got.slice(0, 5).map((c) => c.skill).join(", "));
  }

  // 5. Keywords (BM25) ------------------------------------------------------
  const query = queryTerms(job.tokens, stats);
  const lex = bm25Coverage(query, resume.tokens, stats);
  if (query.size) {
    components.keywords = { score: lex.score, summary: `${lex.matched.length} of ${query.size} key terms from the job found` };
  }

  // 6. Education ---------------------------------------------------------------
  if (job.educationLevel) {
    const lvl = resume.education.level;
    const s = lvl >= job.educationLevel ? 1.0 : lvl === job.educationLevel - 1 ? 0.5 : 0.0;
    const need = EDUCATION_LEVELS[job.educationLevel];
    components.education = { score: s, summary: `${resume.education.label} (job asks for ${need})` };
    if (s < 1.0) gaps.push(`Education: job asks for ${need}`);
  }

  // Combine ----------------------------------------------------------------------
  const active = Object.keys(components).filter((k) => (weights[k] ?? 0) > 0);
  const totalW = sum(active.map((k) => weights[k])) || 1;
  const breakdown = [];
  let total = 0.0;
  for (const key of Object.keys(DEFAULT_WEIGHTS)) {
    if (!active.includes(key)) continue;
    const w = weights[key] / totalW;
    const contribution = components[key].score * w * 100;
    total += contribution;
    breakdown.push({
      key, label: LABELS[key], score: pyRound(components[key].score, 3),
      weight: pyRound(w * 100, 1), points: pyRound(contribution, 1),
      summary: components[key].summary, method: components[key].method ?? null,
    });
  }
  const final = pyRound(total);
  const [bandKey, bandLabel] = band(final);

  const wc = resume.wordCount;
  let confidence: string;
  if (wc < 80) {
    confidence = "low";
    gaps.unshift("Very little text could be read; the file may be a scanned image");
    tips.unshift("Upload a text-based PDF or DOCX (not a scan or photo).");
  } else if (wc < 200 || resume.sections.found.length < 3 || method === "overlap") {
    confidence = "medium";
  } else {
    confidence = "high";
  }

  const byWeightDesc = (xs: [string, number][]) => [...xs].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([t]) => t);
  return {
    engine: ENGINE_VERSION,
    score: final,
    band: bandKey,
    band_label: bandLabel,
    confidence,
    meets_all_must_haves: must.every((c) => c.status === "matched" || c.status === "listed"),
    breakdown,
    must_have: must.map(creditDict),
    nice_to_have: nice.map(creditDict),
    requirements: [...reqMatches].sort((a, b) => a.score - b.score).map((m) => ({
      text: m.text, kind: m.kind, score: pyRound(m.score, 3), evidence: m.evidence, section: m.evidenceSection,
    })),
    requirements_method: method,
    keywords: { matched: byWeightDesc(lex.matched), missing: byWeightDesc(lex.missing) },
    experience: { ...experienceDict(exp), relevant_years: relevantYears },
    required_years: job.minYears,
    education: { ...resume.education },
    required_education: job.educationLevel,
    strengths,
    gaps,
    tips,
    profile: profileDict(resume),
  };
}

export type ScoreResult = Awaited<ReturnType<typeof scoreResume>>;
