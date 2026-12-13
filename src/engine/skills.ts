/** Skill matching against the taxonomy, with evidence and implication links. */
import { pyRe, pyStrip, reEscape, splitlines } from "./py";
import type { Sectioned } from "./sections";
import { TAXONOMY } from "./skillsData";
import { fold } from "./text";

export interface Skill {
  name: string;
  category: string;
  aliases: string[];
  implies: string[];
}

export interface SkillHit {
  skill: string;
  category: string;
  section: string;
  evidence: string;
  count: number;
}

let taxonomyCache: Map<string, Skill> | null = null;

/** Folded canonical name -> skill, in taxonomy order. */
export function taxonomy(): Map<string, Skill> {
  if (taxonomyCache) return taxonomyCache;
  const skills = new Map<string, Skill>();
  for (let raw of splitlines(pyStrip(TAXONOMY))) {
    raw = pyStrip(raw);
    if (!raw || raw.startsWith("#")) continue;
    const [name, category, aliases, implies] = raw.split("|").map((p) => pyStrip(p));
    const aliasList = aliases.split(",").map((a) => pyStrip(a)).filter(Boolean);
    const folded = new Set(aliasList.map((a) => fold(a.replace(/^=+/, ""))));
    if (!folded.has(fold(name))) aliasList.unshift(name.toLowerCase());
    const impliesList = implies.split(",").map((i) => pyStrip(i)).filter(Boolean);
    skills.set(fold(name), { name, category, aliases: aliasList, implies: impliesList });
  }
  taxonomyCache = skills;
  return skills;
}

/** Map free text ("k8s", "ReactJS") to a canonical skill name, if known. */
export function canonical(name: string): string | null {
  const key = fold(pyStrip(name));
  const tax = taxonomy();
  const direct = tax.get(key);
  if (direct) return direct.name;
  for (const skill of tax.values()) {
    for (const alias of skill.aliases) {
      if (alias.startsWith("=")) {
        if (alias.slice(1) === pyStrip(name)) return skill.name;
      } else if (fold(alias) === key) {
        return skill.name;
      }
    }
  }
  return null;
}

/** Flexible separators: "node.js" matches "nodejs", "node js", "node.js". */
function aliasPattern(alias: string): string {
  let prefix = "";
  if (alias && ".-/".includes(alias[0])) {
    // ".net" must keep its dot, or it would match "net profit"
    prefix = "(?:\\.|dot[\\s]?)";
    alias = alias.slice(1);
  }
  const out = [prefix];
  for (const piece of alias.split(/([\s.\-/])/u)) {
    if ([" ", ".", "-", "/"].includes(piece)) out.push("[\\s.\\-/]?");
    else if (piece) out.push(reEscape(piece));
  }
  return out.join("");
}

interface Matcher {
  skill: Skill;
  ci: RegExp | null; // matched against folded text
  cs: RegExp | null; // case-sensitive "=Alias" forms, matched against the original text
}

let matcherCache: Matcher[] | null = null;

function matchers(): Matcher[] {
  if (matcherCache) return matcherCache;
  matcherCache = [...taxonomy().values()].map((skill) => {
    const folded = skill.aliases.filter((a) => !a.startsWith("="));
    const exact = skill.aliases.filter((a) => a.startsWith("=")).map((a) => a.slice(1));
    const ci = folded.length
      ? pyRe("(?<![a-z0-9+#])(?:" +
          [...folded].sort((a, b) => b.length - a.length).map((a) => aliasPattern(fold(a))).join("|") +
          ")(?![a-z0-9+#])")
      : null;
    const cs = exact.length
      ? pyRe("(?<![A-Za-z0-9+#])(?:" + exact.map(reEscape).join("|") + ")(?![A-Za-z0-9+#])")
      : null;
    return { skill, ci, cs };
  });
  return matcherCache;
}

/**
 * Strength of evidence by section: a skill used in experience/projects is stronger
 * evidence than a skill that only appears in a keyword list.
 */
export const SECTION_STRENGTH: Record<string, number> = {
  experience: 1.0, projects: 0.95, certifications: 0.9, summary: 0.85,
  skills: 0.8, achievements: 0.85, education: 0.75, header: 0.7,
  languages: 0.8, personal: 0.5,
};
const SECTION_PRIORITY = ["experience", "projects", "certifications", "achievements", "summary",
  "skills", "education", "languages", "header", "personal"];
const rank = (section: string) => {
  const i = SECTION_PRIORITY.indexOf(section);
  return i < 0 ? 99 : i;
};

function clip(text: string, start: number, end: number, width = 140): string {
  if (text.length <= width) return text;
  const mid = Math.floor((start + end) / 2);
  const lo = Math.max(0, mid - Math.floor(width / 2));
  const hi = Math.min(text.length, lo + width);
  const snippet = pyStrip(text.slice(lo, hi));
  return (lo > 0 ? "…" : "") + snippet + (hi < text.length ? "…" : "");
}

function search(m: Matcher, folded: string, original: string): RegExpExecArray | null {
  return (m.ci ? m.ci.exec(folded) : null) ?? (m.cs ? m.cs.exec(original) : null);
}

/** Canonical skill name -> best hit (strongest section, with an evidence snippet). */
export function findSkills(doc: Sectioned): Map<string, SkillHit> {
  const hits = new Map<string, SkillHit>();
  const foldedLines = doc.lines.map((line) => [line, fold(line.text)] as const);
  for (const m of matchers()) {
    let best: SkillHit | null = null;
    let count = 0;
    for (const [line, folded] of foldedLines) {
      const match = search(m, folded, line.text);
      if (!match) continue;
      count++;
      if (best === null || rank(line.section) < rank(best.section)) {
        best = { skill: m.skill.name, category: m.skill.category, section: line.section,
          evidence: clip(line.text, match.index, match.index + match[0].length), count: 0 };
      }
    }
    if (best) {
      best.count = count;
      hits.set(m.skill.name, best);
    }
  }
  return hits;
}

/** Canonical skill names in free text, in order of first appearance. */
export function skillsInText(text: string): string[] {
  const folded = fold(text);
  const found: [number, string][] = [];
  for (const m of matchers()) {
    const match = search(m, folded, text);
    if (match) found.push([match.index, m.skill.name]);
  }
  found.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return found.map(([, name]) => name);
}

/** Skills implied (transitively) by the skills a candidate has: implied -> source skill. */
export function impliedBy(have: Iterable<string>): Map<string, string> {
  const haveSet = new Set(have);
  const tax = taxonomy();
  const implied = new Map<string, string>();
  const frontier: [string, string][] = [...haveSet].map((n) => [n, n]);
  while (frontier.length) {
    const [name, source] = frontier.pop()!;
    const skill = tax.get(fold(name));
    if (!skill) continue;
    for (const parent of skill.implies) {
      if (!haveSet.has(parent) && !implied.has(parent)) {
        implied.set(parent, source);
        frontier.push([parent, source]);
      }
    }
  }
  return implied;
}

/** Parse a recruiter-entered list ("Python, k8s; React") into canonical names (unknowns kept). */
export function parseSkillList(text: string): string[] {
  const out: string[] = [];
  for (let part of (text || "").split(/[,;\n]+/u)) {
    part = pyStrip(part, " -•\t");
    if (!part) continue;
    const name = canonical(part) ?? pyStrip(part);
    if (!out.some((o) => o.toLowerCase() === name.toLowerCase())) out.push(name);
  }
  return out;
}
