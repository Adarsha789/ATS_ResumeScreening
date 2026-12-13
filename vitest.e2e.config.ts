import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/** End-to-end tests against a running server; see scripts/e2e.sh. */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["tests/e2e/**/*.test.ts"], testTimeout: 120_000, hookTimeout: 60_000, fileParallelism: false, sequence: { concurrent: false } },
});
