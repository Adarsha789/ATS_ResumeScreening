/**
 * Requirement-level semantic matching with a local embedding model (no paid API).
 *
 * Each job requirement line is matched to the most similar chunk of the resume, so the
 * explanation can say which part of the resume satisfies which requirement.
 *
 * Model: BAAI/bge-small-en-v1.5 (Qdrant's ONNX export, ~66 MB, MIT licensed), run on CPU through
 * transformers.js with CLS pooling. If the model is unavailable, a token-overlap fallback with skill
 * canonicalisation is used and the result says so.
 */
import { requiredEducation, requiredYears } from "./experience";
import { pyRe, pySplit, pyLStrip, pyStrip } from "./py";
import { skillsInText } from "./skills";
import { tokenize } from "./text";

export const MODEL_ID = process.env.EMBED_MODEL || "Qdrant/bge-small-en-v1.5-onnx-Q";
// Cosine similarities from bge-small sit roughly in [0.45, 0.95]; rescale to 0..1.
const SIM_FLOOR = 0.58;
const SIM_CEIL = 0.84;
const MAX_CHUNKS = 120;
const MAX_REQUIREMENTS = 30;
const BATCH = 32;

export type Vectors = number[][];

interface Embedder {
  embed(texts: string[]): Promise<Vectors>;
}

let loading: Promise<Embedder | null> | null = null;

export function semanticEnabled(): boolean {
  return !["0", "false", "no"].includes((process.env.ENABLE_SEMANTIC ?? "1").toLowerCase());
}

async function loadEmbedder(): Promise<Embedder | null> {
  try {
    const { env, AutoTokenizer, AutoModel } = await import("@huggingface/transformers");
    env.cacheDir = process.env.MODEL_CACHE_DIR || ".models";
    if (process.env.HF_HUB_OFFLINE === "1") env.allowRemoteModels = false;
    const tokenizer = await AutoTokenizer.from_pretrained(MODEL_ID);
    const model = await AutoModel.from_pretrained(MODEL_ID, {
      subfolder: "", model_file_name: "model_optimized", dtype: "fp32",
    });
    return {
      async embed(texts: string[]): Promise<Vectors> {
        const out: Vectors = [];
        for (let i = 0; i < texts.length; i += BATCH) {
          const batch = texts.slice(i, i + BATCH);
          const inputs = await tokenizer(batch, { padding: true, truncation: true, max_length: 512 });
          const { last_hidden_state: h } = await model(inputs);
          const [n, seq, dim] = h.dims as number[];
          const data = h.data as Float32Array;
          for (let r = 0; r < n; r++) {
            const cls = Array.from(data.subarray(r * seq * dim, r * seq * dim + dim)); // CLS pooling
            const norm = Math.sqrt(cls.reduce((s, x) => s + x * x, 0)) || 1;
            out.push(cls.map((x) => x / norm));
          }
        }
        return out;
      },
    };
  } catch (err) {
    console.error("Embedding model unavailable; falling back to lexical requirement matching", err);
    return null;
  }
}

/** Load the embedding model once per process. Resolves to null if disabled or unavailable. */
export function getEmbedder(): Promise<Embedder | null> {
  if (!semanticEnabled()) return Promise.resolve(null);
  loading ??= loadEmbedder();
  return loading;
}

export async function embed(texts: string[]): Promise<Vectors | null> {
  const model = await getEmbedder();
  if (!model || !texts.length) return null;
  return model.embed(texts);
}

const wordsIn = (text: string) => pySplit(text).length;

/** Group resume lines into chunks of at least ~8 words, never across sections. */
export function chunkResume(lines: [string, string][]): [string, string][] {
  const chunks: [string, string][] = [];
  let buf: string[] = [];
  let bufSection: string | null = null;
  const flush = () => {
    const joined = buf.join(" ");
    if (wordsIn(joined) >= 3) chunks.push([joined, bufSection!]);
  };
  for (const [text, section] of lines) {
    if (section === "personal" || section === "header") continue;
    if (buf.length && (section !== bufSection || text.startsWith("- ") ||
        buf.reduce((s, b) => s + wordsIn(b), 0) >= 30)) {
      flush();
      buf = [];
    }
    buf.push(pyStrip(pyLStrip(text, "- ")));
    bufSection = section;
  }
  if (buf.length) flush();
  // Merge very short chunks into their neighbour within the same section.
  const merged: [string, string][] = [];
  for (const [text, section] of chunks) {
    const last = merged[merged.length - 1];
    if (last && last[1] === section && wordsIn(last[0]) < 8) merged[merged.length - 1] = [`${last[0]} ${text}`, section];
    else merged.push([text, section]);
  }
  return merged.slice(0, MAX_CHUNKS);
}

export interface RequirementMatch {
  text: string;
  kind: string; // must / nice / resp
  score: number; // 0..1
  evidence: string;
  evidenceSection: string;
}

const rescale = (sim: number) => Math.max(0.0, Math.min(1.0, (sim - SIM_FLOOR) / (SIM_CEIL - SIM_FLOOR)));

function overlapScore(req: string, chunk: string): number {
  const reqT = new Set([...tokenize(req), ...skillsInText(req).map((s) => s.toLowerCase())]);
  if (!reqT.size) return 0.0;
  const chunkT = new Set([...tokenize(chunk), ...skillsInText(chunk).map((s) => s.toLowerCase())]);
  let common = 0;
  for (const t of reqT) if (chunkT.has(t)) common++;
  return common / reqT.size;
}

const clip220 = (text: string) => [...text].slice(0, 220).join("");

/** Return [matches, method] where method is "semantic", "overlap" or "none". */
export async function matchRequirements(
  requirements: [string, string][], chunks: [string, string][], reqVectors?: Vectors | null,
  chunkVectors?: Vectors | null,
): Promise<[RequirementMatch[], string]> {
  requirements = requirements.slice(0, MAX_REQUIREMENTS);
  if (!requirements.length || !chunks.length) return [[], "none"];
  if (reqVectors === undefined || reqVectors === null) reqVectors = await embed(requirements.map(([r]) => r));
  if (reqVectors && !chunkVectors) chunkVectors = await embed(chunks.map(([c]) => c));
  const out: RequirementMatch[] = [];
  if (reqVectors && chunkVectors) {
    requirements.forEach(([req, kind], i) => {
      let best = -Infinity;
      let bestJ = 0;
      chunkVectors!.forEach((cv, j) => {
        const sim = reqVectors![i].reduce((s, x, k) => s + x * cv[k], 0);
        if (sim > best) {
          best = sim;
          bestJ = j;
        }
      });
      out.push({ text: req, kind, score: rescale(best), evidence: clip220(chunks[bestJ][0]),
        evidenceSection: chunks[bestJ][1] });
    });
    return [out, "semantic"];
  }
  for (const [req, kind] of requirements) {
    let best = 0.0;
    let bestJ = 0;
    chunks.forEach(([chunk], j) => {
      const s = overlapScore(req, chunk);
      if (s > best) {
        best = s;
        bestJ = j;
      }
    });
    out.push({ text: req, kind, score: Math.min(1.0, best * 1.25), evidence: clip220(chunks[bestJ][0]),
      evidenceSection: chunks[bestJ][1] });
  }
  return [out, "overlap"];
}

const REQ_MIN_WORDS = 4;
const LEADING_MARKERS = pyRe("^[-*\\d.)\\s]+");

/** Pick JD lines that state a requirement or responsibility. */
export function requirementLines(lines: [string, string][]): [string, string][] {
  const reqs: [string, string][] = [];
  for (const [text, kind] of lines) {
    if (!["must", "nice", "resp"].includes(kind)) continue;
    const clean = pyStrip(text.replace(LEADING_MARKERS, ""));
    if (wordsIn(clean) < REQ_MIN_WORDS || [...clean].length > 400) continue;
    if (requiredYears(clean) || requiredEducation(clean)) continue; // handled by experience and education
    reqs.push([clean, kind]);
  }
  return reqs;
}
