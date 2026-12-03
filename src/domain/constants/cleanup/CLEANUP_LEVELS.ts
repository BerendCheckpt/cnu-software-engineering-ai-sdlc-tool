/**
 * Which SonarQube and linter findings a task must fix, chosen by the engineer (ADR 0014): `verbose` LOW and above
 * (the default), `medium` MEDIUM and above, `high` HIGH and BLOCKER only. INFO never counts; HIGH and BLOCKER always
 * do. Findings of other tools (secrets, vulnerable dependencies) are always required.
 */
export const CLEANUP_LEVELS = ["verbose", "medium", "high"] as const;
