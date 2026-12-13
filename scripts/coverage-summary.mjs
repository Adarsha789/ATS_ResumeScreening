// Turn coverage/coverage-summary.json (Vitest json-summary) into a Markdown table for the GitHub job summary.
// Usage: node scripts/coverage-summary.mjs >> "$GITHUB_STEP_SUMMARY"
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const METRICS = [["lines", "Lines"], ["statements", "Statements"], ["functions", "Functions"], ["branches", "Branches"]];

export function formatSummary(summary) {
  const total = summary.total;
  const rows = METRICS.map(([key, label]) => {
    const m = total[key];
    return `| ${label} | ${Number(m.pct).toFixed(2)}% | ${m.covered} / ${m.total} |`;
  });
  return ["### Test coverage", "", "| Metric | Covered | Count |", "|---|---:|---:|", ...rows, ""].join("\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const path = process.argv[2] ?? "coverage/coverage-summary.json";
  process.stdout.write(formatSummary(JSON.parse(readFileSync(path, "utf8"))) + "\n");
}
