import { describe, expect, it } from "vitest";

// @ts-expect-error plain ESM script without type declarations
import { formatSummary } from "../../scripts/coverage-summary.mjs";

describe("coverage summary", () => {
  it("renders a Markdown table of the totals", () => {
    const m = (covered: number, total: number, pct: number) => ({ covered, total, pct, skipped: 0 });
    const out = formatSummary({ total: { lines: m(3, 4, 75), statements: m(1, 3, 33.333), functions: m(0, 0, 100), branches: m(2, 8, 25) } });
    expect(out).toBe([
      "### Test coverage", "", "| Metric | Covered | Count |", "|---|---:|---:|",
      "| Lines | 75.00% | 3 / 4 |", "| Statements | 33.33% | 1 / 3 |", "| Functions | 100.00% | 0 / 0 |",
      "| Branches | 25.00% | 2 / 8 |", "",
    ].join("\n"));
  });
});
