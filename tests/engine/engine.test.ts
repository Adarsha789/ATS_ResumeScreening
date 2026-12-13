/** Engine behaviour tests (ported from tests/test_engine.py): no database needed. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { analyzeJob, CorpusStats, extractText, parseResume, redact, resumeChecks, scoreResume, type ScoreResult }
  from "../../src/engine";
import { parseExperience, requiredEducation, requiredYears } from "../../src/engine/experience";
import { pyRound } from "../../src/engine/py";
import { splitSections } from "../../src/engine/sections";
import { canonical, impliedBy, parseSkillList, skillsInText } from "../../src/engine/skills";
import { ExtractionError, lightStem, tokenize } from "../../src/engine/text";

const FIX = join(import.meta.dirname, "..", "fixtures");
const load = (name: string) => readFileSync(join(FIX, name), "utf8");

describe("skills", () => {
  it("maps aliases to canonical names", () => {
    expect(canonical("k8s")).toBe("Kubernetes");
    expect(canonical("ReactJS")).toBe("React");
    expect(canonical("postgres")).toBe("PostgreSQL");
  });

  it("handles special characters", () => {
    const found = skillsInText("Worked with C++, C#, .NET and Node.js");
    for (const s of ["C++", "C#", ".NET", "Node.js"]) expect(found).toContain(s);
  });

  it("avoids false positives", () => {
    const found = skillsInText("Net profit rose; we rest on weekends; 3rd sem student; less is more; Maya Gurung");
    for (const s of [".NET", "REST APIs", "SEM", "3D Modelling", "CSS"]) expect(found).not.toContain(s);
  });

  it("does not read Java as JavaScript", () => {
    expect(skillsInText("Core Java developer")).toEqual(["Java"]);
  });

  it("follows implications", () => {
    expect(impliedBy(["Django"]).get("Python")).toBe("Django");
    expect(impliedBy(["PostgreSQL"]).has("SQL")).toBe(true);
  });

  it("keeps unknown skills in recruiter lists", () => {
    expect(parseSkillList("python, k8s; Odoo, Some Custom Tool")).toEqual(["Python", "Kubernetes", "ERP", "Some Custom Tool"]);
  });
});

describe("text", () => {
  it("stems consistently", () => {
    expect(new Set(["optimize", "optimized", "optimizing", "optimization"].map(lightStem))).toEqual(new Set(["optimiz"]));
    expect(lightStem("analytics")).toBe("analytics");
  });

  it("drops stop words and keeps phrases", () => {
    const toks = tokenize("Experience with Machine Learning and the C++ language");
    expect(toks).toContain("machine_learning");
    expect(toks).toContain("cplusplus");
    expect(toks).not.toContain("the");
  });

  it("rounds like Python (ties to even on the exact value)", () => {
    expect(pyRound(1.25, 1)).toBe(1.2);
    expect(pyRound(0.75, 1)).toBe(0.8);
    expect(pyRound(2.675, 2)).toBe(2.67);
    expect(pyRound(2.5)).toBe(2);
    expect(pyRound(3.5)).toBe(4);
    expect(pyRound(-0.5)).toBe(-0);
  });
});

describe("experience", () => {
  it("merges overlapping roles", () => {
    const exp = parseExperience(splitSections("Experience\nDev, A  Jan 2020 - Dec 2021\nDev, B  Jun 2021 - Dec 2022\n"));
    expect(exp.method).toBe("timeline");
    expect(exp.years).toBeCloseTo(2.9, 1);
  });

  it("converts Bikram Sambat years", () => {
    const exp = parseExperience(splitSections("Experience\nOfficer, Bank  2075 - 2079\n"));
    expect(exp.roles[0].bsConverted).toBe(true);
    expect(exp.roles[0].start[0]).toBe(2018);
  });

  it("needs a word boundary before month names", () => {
    const exp = parseExperience(splitSections("Experience\nDismay 2019 - 2020\n"));
    expect(exp.roles[0].start).toEqual([2019, 1]);
  });

  it("reads required years and education", () => {
    expect(requiredYears("Minimum 3 years of experience")).toBe(3);
    expect(requiredYears("5+ years of hands-on experience with React")).toBe(5);
    expect(requiredYears("at least two years in sales")).toBe(2);
    expect(requiredEducation("Bachelor's or Master's degree")).toBe(4);
  });
});

describe("scoring", () => {
  const job = analyzeJob(load("jd_backend.txt"), "Senior Backend Developer (Python/Django)");
  const docs = Object.fromEntries(["strong", "medium", "weak"].map((n) => [n, parseResume(load(`resume_${n}.txt`))]));
  const stats = new CorpusStats();
  for (const d of Object.values(docs)) stats.add(d.tokens);
  const results: Record<string, ScoreResult> = {};

  beforeAll(async () => {
    for (const [n, d] of Object.entries(docs)) results[n] = await scoreResume(job, d, { stats });
  });

  it("analyses the job", () => {
    expect(job.mustHave.slice(0, 2)).toEqual(["Python", "Django"]);
    expect(job.niceToHave).toContain("Kubernetes");
    expect(job.minYears).toBe(3);
    expect(job.educationLevel).toBe(4);
  });

  it("ranks strong > medium > weak", () => {
    expect(results.strong.score).toBeGreaterThan(results.medium.score);
    expect(results.medium.score).toBeGreaterThan(results.weak.score);
    expect(results.strong.score).toBeGreaterThanOrEqual(70);
    expect(results.weak.score).toBeLessThan(35);
  });

  it("explains every score", () => {
    const r = results.strong;
    expect(r.meets_all_must_haves).toBe(true);
    expect(r.must_have.every((m) => m.evidence)).toBe(true);
    expect(Math.abs(r.breakdown.reduce((s, b) => s + b.weight, 0) - 100)).toBeLessThanOrEqual(0.5);
    expect(pyRound(r.breakdown.reduce((s, b) => s + b.points, 0))).toBe(r.score);
  });

  it("does not fully count irrelevant experience", () => {
    expect(results.weak.experience.relevant_years).toBe(0);
    expect(results.weak.breakdown.find((b) => b.key === "experience")!.score).toBeLessThan(1);
  });

  it("reports missing must-haves", () => {
    expect(results.medium.gaps.join(" ")).toContain("Django");
  });

  it("lets weights disable a component", async () => {
    const r = await scoreResume(job, docs.strong, { stats, weights: { keywords: 0 } });
    expect(r.breakdown.map((b) => b.key)).not.toContain("keywords");
  });

  it("is stable across batches", async () => {
    const a = (await scoreResume(job, docs.medium, { stats })).score;
    const b = (await scoreResume(job, docs.medium, { stats })).score;
    expect(a).toBe(b);
  });

  it("never lets protected attributes change the score", async () => {
    const base = load("resume_strong.txt");
    const withPersonal = base + "\nPersonal Details\nReligion: Hindu\nCaste: Brahmin\nMarital Status: Married\n" +
      "Date of Birth: 1990-01-01\nGender: Female\n";
    const a = await scoreResume(job, parseResume(base), { stats });
    const b = await scoreResume(job, parseResume(withPersonal), { stats });
    expect(b.score).toBe(a.score);
  });
});

describe("quality and privacy", () => {
  it("flags personal details", () => {
    const res = resumeChecks(parseResume(load("resume_medium.txt")));
    expect(res.checks.find((c) => c.key === "personal")!.status).toBe("warn");
    expect(res.score).toBeGreaterThanOrEqual(0);
    expect(res.score).toBeLessThanOrEqual(100);
  });

  it("redacts identity and protected attributes", () => {
    const doc = parseResume(load("resume_medium.txt"));
    const out = redact(doc.text, doc.name);
    for (const secret of ["Ram", "Thapa", "ram.thapa@example.com", "9800000000", "Hindu", "1999-02-03"]) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain("Laravel");
  });
});

describe("extraction", () => {
  it("reads txt, rejects unknown types", async () => {
    expect(await extractText(new TextEncoder().encode("Hello  world\n\n\n\nBye"), "cv.txt")).toBe("Hello world\n\nBye");
    await expect(extractText(new TextEncoder().encode("hello"), "cv.exe")).rejects.toThrow(ExtractionError);
  });

  it("reports damaged PDF and DOCX files", async () => {
    await expect(extractText(new TextEncoder().encode("%PDF-1.4 garbage"), "cv.pdf")).rejects.toThrow("Could not read this PDF");
    await expect(extractText(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]), "cv.docx")).rejects.toThrow("DOCX");
  });
});
