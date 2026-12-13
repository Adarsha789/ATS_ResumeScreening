// Bundle the worker and command-line scripts into dist/ for the production image, where they run with plain
// `node` next to the Next.js standalone server. Packages with native code or WASM stay external and are
// loaded from node_modules.
import { build } from "esbuild";

await build({
  entryPoints: { worker: "src/worker.ts", migrate: "scripts/migrate.ts", "create-admin": "scripts/create-admin.ts",
    "totp-enroll": "scripts/totp-enroll.ts",
    "fetch-model": "scripts/fetch-model.ts" },
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: "linked",
  external: ["@huggingface/transformers", "onnxruntime-node", "@electric-sql/pglite", "pg-native"],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: "warning",
});
