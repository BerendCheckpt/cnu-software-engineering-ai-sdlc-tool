/** The sources of the first quality stage (ADR 0014); their findings are gated like SonarQube's. */
export const LINTER_SOURCES = ["roslyn", "eslint", "ruff", "mypy", "profile"] as const;
