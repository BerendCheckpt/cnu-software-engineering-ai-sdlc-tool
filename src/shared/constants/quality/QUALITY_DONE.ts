/** The done criterion every migration plan and migration skill ends with (ADR 0014). */
export const QUALITY_DONE = [
  "- `aisdlc quality check` says `Quality gate: PASSED`: the linters (with the aisdlc profiles), then SonarQube.",
  "  BLOCKER and HIGH always block, MEDIUM and LOW unless the engineer chose `--severity medium|high`, INFO never;",
  "  no suppressions added.",
  "- Every test passes, with no fewer tests than before.",
  "- Only then commit, and only then open a pull request.",
] as const;
