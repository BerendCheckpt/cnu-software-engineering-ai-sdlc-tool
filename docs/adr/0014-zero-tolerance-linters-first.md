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
  (fail-closed). **Policy** (`config/quality.yaml`, `QualityPolicy`), for SonarQube and the linters alike (engineer's
  decision, revised 2026-12-03 "for productivity"):
  - INFO is always ignored.
  - BLOCKER and HIGH always block: zero tolerance. aisdlc refuses a `quality.yaml` without them.
  - MEDIUM and LOW block by default, but the engineer may leave them out: per run with `--severity medium` (leaves
    LOW) or `--severity high` (leaves MEDIUM and LOW) on `quality check` and `cleanup analyze`, or in `quality.yaml`.
  - ESLint and ruff findings are always HIGH in code, so they can never be left out.
- **Isolation:** the working tree, uncommitted changes included, is copied by `git ls-files --cached --others
  --exclude-standard` (ignored files and `.git` stay behind), packages are restored in that copy, every tool runs in
  a container (ADR 0008), and the copy is removed afterwards. The repository itself is never written. One exception
  (2026-12-18): the coverage reports the repository's own `sonar-project.properties` names (plain paths inside the
  repository) are copied even when git ignores them, so SonarQube gets the coverage of a repository that ignores its
  generated reports.
- **Runners:** ESLint uses the existing Node 24 runner, the Node the repositories' own Angular builds support (issue
  #22 tracks choosing Node per repository). A new Debian runner `aisdlc/python:1` holds Python 3.13, uv, ruff and
  mypy at pinned versions. `dotnet11` (the Ubuntu-based .NET 11 SDK image) joins `dotnet9` and `dotnet10`.

## Profiles (step 4)
Developers manage one profile per language in `config/quality/profiles/<dotnet|typescript|python>/`, described by
its `profile.yaml` (`check`, `apply`, `devDependencies`). `IProfileSource` reads them, so an organization-level
source can replace the folder later without other changes.

- **A repository can only tighten** (engineer's decision, 2026-12-03): the check always runs the linters *with the
  profile*, whatever the repository configures. The profile's `check` files go into `.aisdlc/profiles/<language>/`
  of the checked copy.
  - ESLint runs with the profile and `--no-inline-config` (eslint-disable comments do not count), and also with the
    repository's own flat config; the findings are combined. Missing profile packages are a blocking finding.
  - ruff runs with the profile and `--ignore-noqa`; mypy with the profile's strict config.
  - Roslyn gets the profile's global analyzer config (every diagnostic at least a warning, code style included)
    through `CustomBeforeMicrosoftCommonProps`, plus `RunAnalyzers` and `EnableNETAnalyzers` forced on.
- **Where a tool cannot be overruled**, `ProfileOverrideSource` reports it as a blocking finding: an `.editorconfig`
  or `.globalconfig` that lowers a severity (none, silent, suggestion, default), `<NoWarn>` in a project file, and
  `#pragma warning disable`, `[SuppressMessage]` and `# type: ignore` in code. A suppression is the engineer's
  decision; it stays visible until the engineer removes it.
- **`aisdlc quality profile diff | apply`**: compares a repository with its languages' profiles and writes only what
  is missing (profile files, pinned devDependencies in package.json). Files or versions that differ are listed, never
  overwritten. The applied `eslint.config.mjs` and `ruff.toml` extend the profile, so local runs and IDEs match the
  check.

## In the clean-up, solution and migration flows (step 5)
- **Measurement.** A clean-up and a solution are measured with the linters (with the profiles) and the profile check
  next to SonarQube, gitleaks and the audits; only the linters that apply run. Here they are not staged: every
  measurement keeps every source's findings, so a SonarQube finding never looks fixed just because lint was not clean.
  A measurement records which sources ran (`Snapshot.sources`): a source that ran before and not now is a regression,
  and a run measured before the linters joined does not count their findings as new.
- **Linters first** (engineer's decision): within each category the linters' batches come before SonarQube's and the
  other tools'; security still comes first.
- **The level** (engineer's decision, revised): `cleanup analyze --severity` decides which MEDIUM and LOW findings are
  planned; BLOCKER and HIGH always are, INFO never. `finish` opens no pull request while a SonarQube or linter finding
  that blocks at the run's level is open, unless the engineer escalated its batch (one issue per finding). MEDIUM and
  LOW findings the level left out stay in the run's SonarQube project and are counted in the PR; INFO is not listed.
- **Solutions** pass `eval` only when the tests pass and no SonarQube or linter finding blocks.
- **Migrations**: every plan and every crystallized migration skill ends with the same done criterion: `aisdlc quality
  check` PASSED, every test passing with no fewer tests, and only then a commit and a pull request.

## Consequences
- **+** The same deterministic gate for the CLI, the skill, the harness (MCP) and, in step 5, clean-ups and migrations.
- **+** A small model gets at most 60 findings, 10 per file, and is told SonarQube waits for clean lint.
- **−** MEDIUM and LOW SonarQube findings now block solutions and clean-up batches by default (they were only
  reported); the engineer can leave them out per run.
- **−** A JavaScript/TypeScript repository needs the profile's ESLint packages as devDependencies;
  `quality profile apply` adds them, and `npm install` updates the lock.
- **−** Existing suppressions (`#pragma`, `[SuppressMessage]`, `# type: ignore`, `<NoWarn>`) now block until removed.
