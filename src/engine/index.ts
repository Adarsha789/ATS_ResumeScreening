/**
 * Resume matching engine.
 *
 * Hybrid and explainable: skill ontology + BM25 + local semantic embeddings + experience
 * timeline + education. Runs on CPU with no paid AI API. No framework imports: keep it that way
 * so it can be tested on its own.
 */
export { analyzeJob, type JobDoc, jobSuggestions, parseResume, profileDict, redact, type ResumeDoc } from "./documents";
export { EDUCATION_LEVELS, setToday } from "./experience";
export { extractText, sniffKind } from "./extract";
export { CorpusStats, type CorpusData } from "./lexical";
export { resumeChecks } from "./quality";
export {
  DEFAULT_WEIGHTS, ENGINE_VERSION, type JobVectors, jobRequirementVectors, LABELS, scoreResume, type ScoreResult,
} from "./scorer";
export { getEmbedder, semanticEnabled } from "./semantic";
export { canonical, parseSkillList } from "./skills";
export { ExtractionError } from "./text";
