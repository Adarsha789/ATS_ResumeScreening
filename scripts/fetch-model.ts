/**
 * Download the embedding model into MODEL_CACHE_DIR and prove it runs (used by the Docker build so production
 * never downloads at runtime). Exits non-zero if the model cannot be loaded.
 */
import { getEmbedder } from "@/engine";

const embedder = await getEmbedder();
if (!embedder) {
  console.error("embedding model failed to load");
  process.exit(1);
}
const [vector] = await embedder.embed(["Python developer with Django experience"]);
console.info(`model ready (${vector.length} dimensions)`);
