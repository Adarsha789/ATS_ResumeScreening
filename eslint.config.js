import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules/", ".models/", ".venv/", "staticfiles/", "static/", "coverage/", ".next/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/engine/**/*.ts"],
    rules: {
      // The engine must stay framework-free so it can be tested and reused on its own.
      "no-restricted-imports": ["error", { patterns: ["next", "next/*", "react", "@prisma/*", "bullmq"] }],
    },
  },
);
