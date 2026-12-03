# ADR 0014: Zero tolerance, linters first, then SonarQube

- **Status:** Accepted
- **Date:** 2026-12-03
- **Amends:** [ADR 0010](0010-sonarqube-fix-loop-and-escalation.md) (what blocks)

## Context
The engineer set the principle: zero trust, and zero tolerance for issues and code smells. Linters run first and
their findings are fixed; SonarQube then detects what is left. Nothing is committed while any linter or SonarQube
finding is open, and no pull request is opened before every test and gate passes. The feature must work as a
standalone Claude Code skill, inside migrations and clean-ups, and in the CLI.

## Decision
- **One command:** `aisdlc quality check [<folder>]`, also the MCP tool `run_quality` (linked repositories only), and
  the skill `skills/aisdlc-quality`. Exit code 1 when the gate fails.
- **Stages** (`StagedFindingSource`): stage `lint` runs every linter that applies to the workspace together; stage
  `sonar` runs only when lint found nothing. A stage that did not run is reported, and fails the gate.
  - **Roslyn** (`DotnetAnalyzerSource`): `dotnet build` with `AnalysisMode=All`, `AnalysisLevel=latest-all`,
    `EnforceCodeStyleInBuild=true`, forced on the command line so project files cannot weaken them (the "All"
    predefined configuration). Errors HIGH, warnings MEDIUM.
  - **ESLint** (`EslintSource`): the repository's flat config and packages, `npx --no-install`. Every message HIGH.
    ESLint cannot be made strict from the command line, so a JS/TS repository without a flat config gets one
    blocking finding until the profile is applied. typescript-eslint replaces TSLint, which is deprecated.
  - **ruff** (`RuffSource`): `--select ALL`. Every diagnostic HIGH.
  - **mypy** (`MypySource`): `--strict`, against the `.venv` that `uv sync --frozen` restored. Errors HIGH, notes INFO.
  - **SonarQube** (`ScannedSonarSource`): the existing scanner and issue source, but it never passes without a real
    scan: an unconfigured SonarQube fails, and a failed scan or server quality gate is a blocking finding.
- **Gate** (`QualityGate`): passes only when every stage ran, nothing blocks and no tool reported a limitation
  (fail-closed). **Policy** (`config/quality.yaml`, `QualityPolicy`): BLOCKER, HIGH, MEDIUM and LOW block, for
  SonarQube and the linters alike; INFO is the only level that never blocks. ESLint and ruff findings are always HIGH
  in code, so no configuration can make them optional.
- **Isolation:** the working tree, uncommitted changes included, is copied by `git ls-files --cached --others
  --exclude-standard` (ignored files and `.git` stay behind), packages are restored in that copy, every tool runs in
  a container (ADR 0008), and the copy is removed afterwards. The repository itself is never written.
- **Runners:** ESLint uses the existing Node 24 runner, the Node the repositories' own Angular builds support (issue
  #22 tracks choosing Node per repository). A new Debian runner `aisdlc/python:1` holds Python 3.13, uv, ruff and
  mypy at pinned versions. `dotnet11` (the Ubuntu-based .NET 11 SDK image) joins `dotnet9` and `dotnet10`.

## Consequences
- **+** The same deterministic gate for the CLI, the skill, the harness (MCP) and, in step 5, clean-ups and migrations.
- **+** A small model gets at most 60 findings, 10 per file, and is told SonarQube waits for clean lint.
- **−** MEDIUM and LOW SonarQube findings now block solutions and clean-up batches too (they were only reported).
- **−** Repositories need a linter configuration; step 4 adds managed profiles and a check that a repository only
  tightens them.
