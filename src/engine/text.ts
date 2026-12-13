/** Text normalisation and tokenisation (no framework imports). */
import { pyRe, pySplit, reEscape } from "./py";

export const MAX_EXTRACT_CHARS = 200_000;

export class ExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExtractionError";
  }
}

const BULLETS = "•●▪■◦○◆◇►▶➢➤✓✔∙\xb7*";
const BULLET_CLASS = `[${reEscape(BULLETS)}]`;
const LEADING_BULLET = pyRe(`^[ \\t]*${BULLET_CLASS}\\s*`, "gm");
const ANY_BULLET = pyRe(BULLET_CLASS, "g");

/** Unicode-normalise, unify dashes/bullets and tidy whitespace while keeping lines. */
export function normalizeDocument(text: string): string {
  let t = (text || "").normalize("NFKC");
  t = t.replaceAll("\xa0", " ").replaceAll("\u200b", "");
  t = t.replace(/[‐-―−]/gu, "-");
  t = t.replace(/[‘’]/gu, "'");
  t = t.replace(/[“”]/gu, '"');
  t = t.replace(LEADING_BULLET, "- ");
  t = t.replace(ANY_BULLET, " - ");
  t = t.replace(/[ \t\r\f\v]+/gu, " ");
  t = t.replace(/ *\n */gu, "\n");
  t = t.replace(/\n{3,}/gu, "\n\n");
  return t.replace(pyRe("^\\s+|\\s+$", "g"), "");
}

const combiningCache = new Map<string, boolean>();

/** unicodedata.combining(ch) != 0, detected through canonical reordering. */
function isCombining(ch: string): boolean {
  let known = combiningCache.get(ch);
  if (known === undefined) {
    // "a" + ch + U+0334 (class 1) reorders when class(ch) > 1;
    // "a" + U+0301 (class 230) + ch reorders when 0 < class(ch) < 230.
    const a = "a" + ch + "̴";
    const b = "á" + ch;
    known = a.normalize("NFD") !== a || b.normalize("NFD") !== b;
    combiningCache.set(ch, known);
  }
  return known;
}

/** Lower-case and strip accents: the form used for matching. */
export function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, (m) => (isCombining(m) ? "" : m))
    .toLowerCase();
}

// ---------------------------------------------------------------------------
// Tokenisation for lexical scoring (BM25) and fallback overlap.
// ---------------------------------------------------------------------------

export const PHRASES: Record<string, string> = {
  "c++": "cplusplus", "c#": "csharp", ".net": "dotnet", "node.js": "nodejs",
  "vue.js": "vuejs", "react.js": "react", "next.js": "nextjs", "ci/cd": "cicd",
  "machine learning": "machine_learning", "deep learning": "deep_learning",
  "data science": "data_science", "computer vision": "computer_vision",
  "natural language processing": "nlp", "project management": "project_management",
  "supply chain": "supply_chain", "customer service": "customer_service",
  "digital marketing": "digital_marketing", "social media": "social_media",
  "human resources": "human_resources", "financial analysis": "financial_analysis",
  "accounts payable": "accounts_payable", "accounts receivable": "accounts_receivable",
  "quality assurance": "quality_assurance", "rest api": "rest_api",
  "business development": "business_development", "power bi": "power_bi",
};
const PHRASE_RE = pyRe(
  Object.keys(PHRASES)
    .sort((a, b) => b.length - a.length)
    .map((p) => `(?<![a-z0-9])${reEscape(p)}(?![a-z0-9])`)
    .join("|"),
  "g",
);

export const STOP_WORDS = new Set(pySplit(`
a about above after again against all also am an and any are as at be because been before being below
between both but by can could did do does doing down during each etc eg few for from further had has
have having he her here hers him his how i ie if in into is it its itself just me more most my no nor
not now of off on once only or other our ours out over own per same she should so some such than that
the their theirs them then there these they this those through to too under until up upon us very via
was we were what when where which while who whom why will with within without would you your yours
shall may might must etc
resume cv curriculum vitae page name email phone mobile address contact linkedin github
experience experiences skill skills responsible responsibility responsibilities ability able knowledge
work worked working job role roles position team teams member members company organization candidate
candidates requirement requirements required preferred plus strong excellent good great well year years
month months day days include including includes looking seeking join opportunity apply new using use
used based level high etc various related relevant field fields area areas minimum least
january february march april june july august september october november december present current
jan feb mar apr jun jul aug sep sept oct nov dec
`));

const KEEP_S = new Set(["aws", "css", "sass", "less", "kubernetes", "jenkins", "pandas", "analytics",
  "statistics", "economics", "mathematics", "physics", "sales", "news", "ads",
  "apis", "ios", "macos", "redis", "express", "tableau", "series", "class"]);

/** Conservative English stemmer: plurals and common verb endings only. */
export function lightStem(word: string): string {
  if ([...word].length <= 3 || KEEP_S.has(word) || word.includes("_")) return word;
  let w = stemSuffix(word);
  // Drop a final silent "e" so optimize/optimized/optimizing all meet at "optimiz".
  if ([...w].length > 4 && w.endsWith("e") && !w.endsWith("ee") && !w.endsWith("ue")) w = w.slice(0, -1);
  return w;
}

const SUFFIXES: [string, string][] = [["izations", "iz"], ["ization", "iz"], ["isation", "iz"], ["ations", "at"],
  ["ation", "at"], ["ise", "iz"], ["ised", "iz"], ["ising", "iz"]];

function undouble(base: string): string {
  const n = base.length;
  if (n > 2 && base[n - 1] === base[n - 2] && !"lsz".includes(base[n - 1])) return base.slice(0, -1);
  return base;
}

function stemSuffix(word: string): string {
  const len = word.length;
  for (const [suffix, repl] of SUFFIXES) {
    if (word.endsWith(suffix) && len - suffix.length >= 3) return word.slice(0, -suffix.length) + repl;
  }
  if (word.endsWith("ies") && len > 4) return word.slice(0, -3) + "y";
  if (["sses", "ches", "shes", "xes"].some((s) => word.endsWith(s))) return word.slice(0, -2);
  if (word.endsWith("s") && !["ss", "us", "is", "os"].some((s) => word.endsWith(s))) return word.slice(0, -1);
  if (word.endsWith("ing") && len > 5) return undouble(word.slice(0, -3));
  if (word.endsWith("ied") && len > 4) return word.slice(0, -3) + "y";
  if (word.endsWith("ed") && len > 4) return undouble(word.slice(0, -2));
  return word;
}

const TOKEN_RE = /[a-z][a-z0-9_]+|[0-9]+[a-z]+[a-z0-9]*/gu;

export function tokenize(text: string, { stem = true }: { stem?: boolean } = {}): string[] {
  let t = fold(text);
  t = t.replace(PHRASE_RE, (m) => ` ${PHRASES[m]} `);
  const out: string[] = [];
  for (const raw of t.match(TOKEN_RE) ?? []) {
    if (STOP_WORDS.has(raw) || raw.length < 2) continue;
    const tok = stem ? lightStem(raw) : raw;
    if (!STOP_WORDS.has(tok)) out.push(tok);
  }
  return out;
}

const WORD_RE = pyRe("\\w+", "g");
export function wordCount(text: string): number {
  return (text || "").match(WORD_RE)?.length ?? 0;
}
