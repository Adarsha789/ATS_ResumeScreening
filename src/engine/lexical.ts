/**
 * BM25 keyword relevance with platform-wide (stable) document frequencies.
 *
 * IDF comes from CorpusStats, which the application keeps across all documents it has parsed,
 * so a resume's keyword score is the same in every batch.
 */
const K1 = 1.2;
const B = 0.75;
const MAX_QUERY_TERMS = 60;

export interface CorpusData {
  n_docs: number;
  total_len: number;
  df: Record<string, number>;
}

export class CorpusStats {
  df: Map<string, number>;

  constructor(public nDocs = 0, public totalLen = 0, df: Map<string, number> = new Map()) {
    this.df = df;
  }

  get avgdl(): number {
    return this.nDocs ? this.totalLen / this.nDocs : 400.0;
  }

  idf(term: string): number {
    const n = this.nDocs;
    const d = this.df.get(term) ?? 0;
    // BM25+ style smoothing keeps IDF positive for very common terms.
    return n ? Math.log(1 + (n - d + 0.5) / (d + 0.5)) : 1.0;
  }

  add(tokens: string[]): void {
    this.nDocs += 1;
    this.totalLen += tokens.length;
    for (const t of new Set(tokens)) this.df.set(t, (this.df.get(t) ?? 0) + 1);
  }

  toJSON(): CorpusData {
    return { n_docs: this.nDocs, total_len: this.totalLen, df: Object.fromEntries(this.df) };
  }

  static fromJSON(data?: Partial<CorpusData> | null): CorpusStats {
    return new CorpusStats(Math.trunc(Number(data?.n_docs ?? 0)), Math.trunc(Number(data?.total_len ?? 0)),
      new Map(Object.entries(data?.df ?? {})));
  }
}

export interface LexicalResult {
  score: number; // 0..1
  matched: [string, number][];
  missing: [string, number][];
}

function counts(tokens: string[]): Map<string, number> {
  const tf = new Map<string, number>();
  for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
  return tf;
}

/** Pick the most informative JD terms; weight = idf * (1 + log tf). */
export function queryTerms(jdTokens: string[], stats: CorpusStats): Map<string, number> {
  const weighted: [string, number][] = [];
  for (const [t, c] of counts(jdTokens)) if (t.length > 2) weighted.push([t, stats.idf(t) * (1 + Math.log(c))]);
  weighted.sort((a, b) => b[1] - a[1]); // stable, like Python's sorted(reverse=True)
  return new Map(weighted.slice(0, MAX_QUERY_TERMS));
}

/** Normalised BM25: sum of saturated term matches divided by the ideal (all terms present). */
export function bm25Coverage(query: Map<string, number>, docTokens: string[], stats: CorpusStats): LexicalResult {
  if (!query.size) return { score: 0.0, matched: [], missing: [] };
  const tf = counts(docTokens);
  const dl = docTokens.length || 1;
  const norm = K1 * (1 - B + B * dl / stats.avgdl);
  let got = 0.0;
  let ideal = 0.0;
  const matched: [string, number][] = [];
  const missing: [string, number][] = [];
  for (const [term, w] of query) {
    ideal += w;
    const f = tf.get(term) ?? 0;
    if (f) {
      const sat = f * (K1 + 1) / (f + norm) / (K1 + 1);
      got += w * Math.min(1.0, sat * 1.6); // one or two clear mentions ~ full credit
      matched.push([term, w]);
    } else {
      missing.push([term, w]);
    }
  }
  const score = ideal ? got / ideal : 0.0;
  return { score: Math.min(1.0, score), matched, missing };
}
