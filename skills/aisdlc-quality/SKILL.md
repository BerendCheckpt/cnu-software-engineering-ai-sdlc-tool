---
name: aisdlc-quality
description: Zero-tolerance code analysis before anything is committed: linters first (Roslyn analyzers with the All rule set for .NET, ESLint with typescript-eslint for JavaScript/TypeScript, ruff and mypy through uv for Python), then SonarQube on what is left. Use before a commit or a pull request, after a fix, in migrations and clean-ups, or when asked "is this clean", "run the linters", "run sonar", "check code quality", "can I commit this".
---

# aisdlc quality

`aisdlc quality check` judges the working tree as it is now, uncommitted changes included. BLOCKER and HIGH always
block (zero tolerance); MEDIUM and LOW block unless the engineer chose to leave them out; INFO is always ignored. It never changes the repository: it copies the tracked and new,
not-ignored files to a throw-away folder, restores packages there in a container, and runs every tool in a container.

Run commands as `node "$AISDLC_HOME/dist/adapters/cli/main.js" <command>` (or `aisdlc <command>` when it is linked).

## The check

1. `aisdlc quality check [<folder>]` (the current folder by default). The exit code is 0 when the gate passed, 1
   when it failed. Only the engineer decides to leave MEDIUM or LOW out (`--severity medium|high`); never choose
   that yourself.
2. Read the output from the top:
   - `Quality gate: PASSED` — nothing blocks. Committing and opening a pull request are allowed, once the tests pass.
   - `Quality gate: FAILED` — each line is `SEVERITY tool file:line [rule] message`. At most 60 findings are shown,
     10 per file.
   - `sonar: not run, an earlier stage is not clean` — SonarQube waits until the linters are clean. Fix the lint
     findings first.
   - `not seen: …` — a tool could not look at something (for example SonarQube hotspots without permission). The
     gate fails until that is solved; tell the engineer, do not work around it.
3. Fix every listed finding, the smallest change that removes it, in the order shown. Then run the check again.
4. Repeat until it says PASSED.

## Rules

- **Never commit, push or open a pull request while the gate fails.** Tests must pass too.
- **Never silence a finding**: no `eslint-disable`, `# noqa`, `# type: ignore`, `#pragma warning disable`,
  `[SuppressMessage]`, `.editorconfig` severity changes, or rules switched off in a config. If a finding looks wrong,
  stop and ask the engineer; a suppression is the engineer's decision, never the agent's.
- Do not change the linter configuration or the aisdlc profiles to make a finding go away.
- The linters always run with the aisdlc profile; the repository's own config can only add rules. Suppressions do
  not work and are reported themselves (`aisdlc/pragma-suppression`, `aisdlc/suppress-message`, `aisdlc/type-ignore`,
  `aisdlc/nowarn`, `aisdlc/severity-lowered`): fix the code, and leave removing an existing suppression's reason to
  the engineer if it is not obvious.
- `aisdlc/eslint-packages-missing`: tell the engineer to run `aisdlc quality profile apply` and `npm install`.
- A tool error (`eslint failed: …`, `dotnet build failed: …`) is not a clean result. Report it; do not retry in a
  loop.

## Profiles

The rules come from the aisdlc profiles in `config/quality/profiles/<dotnet|typescript|python>/`, managed by the
developers. To make a repository's own config, IDE and local runs match:

- `aisdlc quality profile diff [<folder>]` — what is missing (`-`), identical (`=`) or different (`!`).
- `aisdlc quality profile apply [<folder>]` — writes only what is missing; never overwrites. Show the engineer the
  result, and for a changed package.json tell them to run `npm install`. Do not commit for them.

## What runs

| Stage | Tool | Strictness |
|---|---|---|
| 1. lint | Roslyn analyzers (`dotnet build`) | `AnalysisMode=All`, `AnalysisLevel=latest-all`, the profile's global analyzer config (every diagnostic a warning, code style included); warnings and errors block |
| 1. lint | ESLint | the profile (typescript-eslint strict and stylistic) plus the repository's own config; inline disables ignored; every message blocks |
| 1. lint | ruff (via uv) | the profile (every rule), `# noqa` ignored; every diagnostic blocks |
| 1. lint | mypy (via uv) | the profile (strict), with the packages from `uv.lock` |
| 1. lint | profile check | lowered severities, `<NoWarn>`, `#pragma warning disable`, `[SuppressMessage]`, `# type: ignore` |
| 2. sonar | SonarQube scanner | runs only after stage 1 is clean; issues and hotspots block like the linters' (INFO never) |

Repository-level checks (Dependabot, GitHub code scanning) are outside this skill.
