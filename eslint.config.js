import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules/", ".models/", ".venv/", "staticfiles/", "static/", "coverage/", ".next/", ".data/", "dist/", "next-env.d.ts"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Plain Node scripts
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: { process: "readonly", console: "readonly" } },
  },
  {
    files: ["src/**/*.tsx"],
    plugins: { "react-hooks": reactHooks },
    rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "warn" },
  },
  {
    files: ["src/engine/**/*.ts"],
    rules: {
      // The engine must stay framework-free so it can be tested and reused on its own.
      "no-restricted-imports": ["error", { patterns: ["next", "next/*", "react", "react-dom", "drizzle-orm", "drizzle-orm/*",
        "bullmq", "ioredis", "pg", "@/db", "@/db/*", "@/server/*", "@/app/*", "@/lib/*"] }],
    },
  },
);
