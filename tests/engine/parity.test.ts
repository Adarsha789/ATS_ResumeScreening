/**
 * The TypeScript engine must reproduce the Python engine it replaced. tests/parity/golden.json
 * holds the Python outputs (recorded by tests/parity/generate_golden.py before the Python engine was removed; see git history) for every public step,
 * from stemming to full scores.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  analyzeJob, CorpusStats, extractText, jobSuggestions, parseResume, profileDict, redact, resumeChecks,
  scoreResume, setToday,
} from "../../src/engine";
import { parseExperience, experienceDict, requiredEducation, requiredYears } from "../../src/engine/experience";
import { splitSections } from "../../src/engine/sections";
import { requirementLines } from "../../src/engine/semantic";
import { canonical, findSkills, impliedBy, parseSkillList, skillsInText } from "../../src/engine/skills";
import { pySorted } from "../../src/engine/py";
import { fold, lightStem, normalizeDocument, tokenize } from "../../src/engine/text";

const ROOT = join(import.meta.dirname, "..");
const FIX = join(ROOT, "fixtures");
const golden = JSON.parse(readFileSync(join(ROOT, "parity", "golden.json"), "utf8"));
const fixture = (name: string) => readFileSync(join(FIX, name), "utf8");

/** Deep comparison listing every difference; numbers within `tol`; keys in `skip` ignored. */
function diff(actual: unknown, expected: unknown, tol = 1e-9, skip = new Set<string>(), path = "$"): string[] {
  if (typeof expected === "number" && typeof actual === "number") {
    return Math.abs(actual - expected) <= tol ? [] : [`${path}: ${actual} != ${expected}`];
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return [`${path}: not an array`];
    if (actual.length !== expected.length) return [`${path}: length ${actual.length} != ${expected.length}`];
    return expected.flatMap((e, i) => diff(actual[i], e, tol, skip, `${path}[${i}]`));
  }
  if (expected && typeof expected === "object") {
    if (!actual || typeof actual !== "object") return [`${path}: not an object`];
    const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
    return [...keys].filter((k) => !skip.has(k)).flatMap((k) =>
      diff((actual as Record<string, unknown>)[k], (expected as Record<string, unknown>)[k], tol, skip, `${path}.${k}`));
  }
  if (typeof expected === "string" && typeof actual === "string") {
    const norm = (x: string) => (skip.has("via") ? x.replace(VIA_GAP, "$1; * suggests") : x);
    if (norm(actual) === norm(expected)) return [];
  }
  return actual === expected ? [] : [`${path}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`];
}

// Gap text that names the "via" skill: "SQL not mentioned; PostgreSQL suggests related knowledge".
const VIA_GAP = /^(.+ not mentioned); .+ suggests/;

const RESUMES = ["resume_strong", "resume_medium", "resume_weak", "resume_accountant_bs", "resume_marketing",
  "resume_dev_tables"];
const JOBS: [string, string][] = [["jd_backend", "Senior Backend Developer (Python/Django)"],
  ["jd_accountant", "Senior Accountant"], ["jd_frontend_plain", "Frontend Engineer"], ["jd_backend", ""]];

beforeAll(() => setToday(golden.today));
afterAll(() => setToday(null));

describe("text", () => {
  it("stems like Python", () => {
    for (const [word, stem] of Object.entries(golden.stem)) expect(lightStem(word), word).toBe(stem);
  });

  it("folds, normalises, tokenises and finds skills like Python", () => {
    for (const t of golden.texts) {
      expect(fold(t.text), t.text).toBe(t.fold);
      expect(normalizeDocument(t.text), t.text).toBe(t.normalized);
      expect(tokenize(t.text), t.text).toEqual(t.tokens);
      expect(tokenize(t.text, { stem: false }), t.text).toEqual(t.tokens_nostem);
      expect(skillsInText(t.text), t.text).toEqual(t.skills);
    }
  });
});

describe("requirements parsing", () => {
  it("required years and education", () => {
    for (const [text, years] of Object.entries(golden.required_years)) expect(requiredYears(text), text).toBe(years);
    for (const [text, lvl] of Object.entries(golden.required_education)) expect(requiredEducation(text), text).toBe(lvl);
  });

  it("experience timelines (overlaps, Bikram Sambat, Devanagari digits)", () => {
    for (const [text, exp] of Object.entries(golden.experience)) {
      expect(diff(experienceDict(parseExperience(splitSections(text))), exp), text).toEqual([]);
    }
  });

  it("skills: canonical names, lists and implications", () => {
    for (const [text, name] of Object.entries(golden.canonical)) expect(canonical(text), text).toBe(name);
    for (const [text, list] of Object.entries(golden.skill_lists)) expect(parseSkillList(text), text).toEqual(list);
    for (const { have, implied } of golden.implied) expect(pySorted(impliedBy(have).keys())).toEqual(implied);
  });
});

describe("resumes", () => {
  it.each(RESUMES)("%s parses identically", (name) => {
    const g = golden.resumes[name];
    const doc = parseResume(fixture(`${name}.txt`));
    expect(diff(profileDict(doc), g.profile)).toEqual([]);
    expect(doc.sections.lines.map((l) => [l.no, l.text, l.section])).toEqual(g.lines);
    expect(diff(Object.fromEntries(doc.skills), g.skills)).toEqual([]);
    expect(doc.tokens).toEqual(g.tokens);
    expect(diff(resumeChecks(doc), g.checks)).toEqual([]);
    expect(redact(doc.text, doc.name)).toBe(g.redacted);
  });

  it.each(Object.keys(golden.files))("%s extracts to the same skills", async (file) => {
    const g = golden.files[file];
    const text = await extractText(readFileSync(join(FIX, file)), file);
    expect(pySorted(findSkills(splitSections(text)).keys())).toEqual(g.skills);
    // Extractors differ in whitespace, never in words.
    const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu));
    const [a, b] = [words(text), words(g.text)];
    const common = [...a].filter((w) => b.has(w)).length;
    expect(common / new Set([...a, ...b]).size).toBeGreaterThan(0.97);
  });
});

describe("jobs", () => {
  it.each(JOBS)("%s (%s) analyses identically", (jd, title) => {
    const g = golden.jobs[`${jd}|${title}`];
    const job = analyzeJob(fixture(`${jd}.txt`), title);
    expect(job.mustHave).toEqual(g.must_have);
    expect(job.niceToHave).toEqual(g.nice_to_have);
    expect(job.minYears).toBe(g.min_years);
    expect(job.educationLevel).toBe(g.education_level);
    expect(job.lines).toEqual(g.lines);
    expect(job.tokens).toEqual(g.tokens);
    expect(requirementLines(job.lines)).toEqual(g.requirements);
    if (title) expect(jobSuggestions(fixture(`${jd}.txt`), title)).toEqual(golden.suggestions[jd]);
  });
});

/** Score every (job, resume) pair the golden file holds, in the current ENABLE_SEMANTIC mode. */
async function scoreAll() {
  const docs = Object.fromEntries(RESUMES.map((n) => [n, parseResume(fixture(`${n}.txt`))]));
  const stats = new CorpusStats();
  for (const d of Object.values(docs)) stats.add(d.tokens);
  const out: Record<string, unknown> = {};
  for (const [jd, title] of JOBS) {
    const job = analyzeJob(fixture(`${jd}.txt`), title);
    for (const [name, doc] of Object.entries(docs)) out[`${jd}|${title}|${name}`] = await scoreResume(job, doc, { stats });
  }
  const job = analyzeJob(fixture("jd_backend.txt"), "Senior Backend Developer");
  out["weights:keywords0"] = await scoreResume(job, docs.resume_strong, { stats, weights: { keywords: 0 } });
  out["weights:custom"] = await scoreResume(job, docs.resume_medium,
    { stats, weights: { must_have: 50, education: 20, requirements: 0 } });
  out["empty-stats"] = await scoreResume(job, docs.resume_weak);
  return { out, stats };
}

// "via" (which owned skill implies a missing one) depends on Python's random set order, so any
// owned skill that implies the missing one is accepted; the test below checks that it does.
const SKIP = new Set(["via"]);

describe("implied skills", () => {
  it("name an owned skill that really implies the missing one", async () => {
    process.env.ENABLE_SEMANTIC = "0";
    const { out } = await scoreAll();
    let checked = 0;
    for (const result of Object.values(out) as { must_have: { status: string; via: string; skill: string }[];
      nice_to_have: { status: string; via: string; skill: string }[]; profile: { skills: string[] } }[]) {
      for (const c of [...result.must_have, ...result.nice_to_have].filter((x) => x.status === "implied")) {
        expect(result.profile.skills).toContain(c.via);
        expect(impliedBy([c.via]).has(c.skill)).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe("scores (token-overlap requirement matching)", () => {
  it("match the Python engine exactly", async () => {
    process.env.ENABLE_SEMANTIC = "0";
    const { out, stats } = await scoreAll();
    expect(diff(stats.toJSON(), golden.corpus)).toEqual([]);
    for (const [key, expected] of Object.entries(golden.scores_overlap)) {
      expect(diff(out[key], expected, 1e-9, SKIP), key).toEqual([]);
    }
  }, 60_000);
});

describe.runIf(process.env.TEST_SEMANTIC === "1")("scores (semantic, embedding model)", () => {
  it("match the Python engine within embedding precision", async () => {
    process.env.ENABLE_SEMANTIC = "1";
    const { out } = await scoreAll();
    for (const [key, expected] of Object.entries(golden.scores_semantic)) {
      const actual = out[key] as { score: number; requirements_method: string };
      const e = expected as { score: number; requirements_method: string };
      expect(actual.requirements_method, key).toBe(e.requirements_method);
      expect(Math.abs(actual.score - e.score), key).toBeLessThanOrEqual(1);
      // Requirement scores are rescaled cosine similarities; allow float32 noise.
      expect(diff(actual, expected, 2e-3, new Set(["via", "score", "points", "summary"])), key).toEqual([]);
    }
  }, 600_000);
});
