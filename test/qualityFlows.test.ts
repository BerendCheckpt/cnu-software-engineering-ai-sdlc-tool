import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MeasureWorkspace } from "../src/application/classes/cleanup/MeasureWorkspace.js";
import { RunEvaluations } from "../src/application/classes/evaluation/RunEvaluations.js";
import { ProposeSolution } from "../src/application/classes/solution/ProposeSolution.js";
import { CleanupPlanner } from "../src/domain/classes/cleanup/CleanupPlanner.js";
import { CleanupRun } from "../src/domain/classes/cleanup/CleanupRun.js";
import { ValidPr } from "../src/domain/classes/cleanup/ValidPr.js";
import { EvaluationResult } from "../src/domain/classes/evaluation/EvaluationResult.js";
import { isRequired } from "../src/domain/helpers/cleanup/isRequired.js";
import type { Finding } from "../src/domain/interfaces/cleanup/Finding.js";
import type { Snapshot } from "../src/domain/interfaces/cleanup/Snapshot.js";
import type { CleanupLevel } from "../src/domain/types/cleanup/CleanupLevel.js";
import { ContainerGateFactory } from "../src/infrastructure/classes/cleanup/ContainerGateFactory.js";
import { SonarClient } from "../src/infrastructure/classes/evaluation/SonarClient.js";
import type { PostgresDatabase } from "../src/infrastructure/classes/postgres/PostgresDatabase.js";
import { PostgresSolutionStore } from "../src/infrastructure/classes/postgres/PostgresSolutionStore.js";
import type { CleanupGates } from "../src/ports/interfaces/cleanup/CleanupGates.js";
import type { ICleanupGateFactory } from "../src/ports/interfaces/cleanup/ICleanupGateFactory.js";
import type { IFindingSource } from "../src/ports/interfaces/cleanup/IFindingSource.js";
import type { IProcessRunner } from "../src/ports/interfaces/process/IProcessRunner.js";
import { fixLoopFor, mirrorWithRemote, shippedProfiles, tempDir, testDatabase } from "./helpers.js";

const finding = (
  source: string, file: string, line: number, category: Finding["category"] = "maintainability", severity = "HIGH", rule = "R1",
): Finding => ({ source, rule, category, severity, file, line, message: `${source} ${rule} at ${file}:${String(line)}` });

/** A finding source; with `applies` set it is a linter. Counts its calls; `check` runs before it answers. */
class FakeSource implements IFindingSource {
  calls = 0;
  appliesTo?: (workspace: string) => boolean;
  constructor(
    readonly name: string,
    private readonly found: Finding[] = [],
    applies?: boolean,
    private readonly check: (workspace: string) => void = () => undefined,
  ) {
    if (applies !== undefined) this.appliesTo = () => applies;
  }
  collect(workspace: string): Promise<Finding[]> {
    this.calls++;
    this.check(workspace);
    return Promise.resolve(this.found);
  }
}

const describeBatches = (planner: CleanupPlanner, findings: Finding[]) =>
  planner.plan("r1", findings).map((b) => `${b.category}:${b.findings.map((f) => `${f.source}@${f.file}`).join(",")}`);

describe("CleanupPlanner with linters (ADR 0014)", () => {
  const planner = new CleanupPlanner({ maxFindings: 2, maxFiles: 5 }, ["security", "maintainability"]);

  it("plans a category's linter findings before its SonarQube and other findings, security still first", () => {
    expect(describeBatches(planner, [
      finding("sonar", "a.ts", 1), finding("eslint", "b.ts", 1), finding("gitleaks", "c.ts", 1, "security"),
      finding("roslyn", "d.cs", 1), finding("ruff", "e.py", 1, "security"), finding("profile", "f.json", 1),
    ])).toEqual([
      "format:",
      "security:ruff@e.py",
      "security:gitleaks@c.ts",
      "maintainability:eslint@b.ts,roslyn@d.cs",
      "maintainability:profile@f.json",
      "maintainability:sonar@a.ts",
    ]);
  });

  it("plans only the findings it is given, linters first, numbered in order", () => {
    const batches = planner.plan("r1", [
      finding("sonar", "a.ts", 1), finding("mypy", "d.py", 1), finding("sonar", "b.ts", 1, "security"),
    ]);
    expect(batches.map((b) => `${String(b.number)} ${b.category}:${b.findings.map((f) => f.source).join(",")}`))
      .toEqual(["0 format:", "1 security:sonar", "2 maintainability:mypy", "3 maintainability:sonar"]);
    expect(describeBatches(planner, [])).toEqual(["format:"]);
  });
});

describe("isRequired at each severity level (ADR 0014)", () => {
  const levels: CleanupLevel[] = ["verbose", "medium", "high"];
  const required = (source: string, severity: string) => levels.map((level) => isRequired(finding(source, "a.ts", 1, "bug", severity), level));

  it("never requires INFO, and always requires BLOCKER and HIGH, for SonarQube and the linters alike", () => {
    for (const source of ["sonar", "eslint", "roslyn", "ruff", "mypy", "profile"]) {
      expect(required(source, "INFO"), source).toEqual([false, false, false]);
      expect(required(source, "BLOCKER"), source).toEqual([true, true, true]);
      expect(required(source, "HIGH"), source).toEqual([true, true, true]);
      expect(required(source, "CRITICAL"), source).toEqual([true, true, true]);
    }
  });

  it("requires MEDIUM at verbose and medium only, and LOW at verbose only, for SonarQube and the linters alike", () => {
    for (const source of ["sonar", "ESLint", "roslyn", "ruff", "mypy"]) {
      expect(required(source, "MEDIUM"), source).toEqual([true, true, false]);
      expect(required(source, "MAJOR"), source).toEqual([true, true, false]);
      expect(required(source, "LOW"), source).toEqual([true, false, false]);
      expect(required(source, "minor"), source).toEqual([true, false, false]);
    }
  });

  it("always requires the other tools' findings, whatever their severity", () => {
    for (const source of ["gitleaks", "npm-audit", "dotnet-vulnerable"]) {
      for (const severity of ["HIGH", "MEDIUM", "LOW", "INFO"]) {
        expect(required(source, severity), `${source} ${severity}`).toEqual([true, true, true]);
      }
    }
  });
});

const snapshot = (findings: Finding[], sources?: string[]): Snapshot => ({
  gates: [{ kind: "vitest", passed: true, skipped: false, tests: { total: 1, failed: 0, failing: [] } }],
  findings,
  ...(sources ? { sources } : {}),
});

describe("ValidPr and the finding sources that ran (ADR 0014)", () => {
  const options = { fewerTestsApproved: false };

  it("reports a source that ran for the reference and did not run now", () => {
    const reference = snapshot([], ["eslint", "sonar", "gitleaks"]);
    expect(ValidPr.problems(reference, snapshot([], ["sonar"]), options))
      .toEqual(["eslint ran before but did not run now", "gitleaks ran before but did not run now"]);
    expect(ValidPr.problems(reference, snapshot([], ["sonar", "gitleaks", "eslint", "ruff"]), options)).toEqual([]);
  });

  it("does not ask for sources when the reference does not name them (an old run)", () => {
    expect(ValidPr.problems(snapshot([]), snapshot([], ["sonar"]), options)).toEqual([]);
    expect(ValidPr.problems(snapshot([]), snapshot([]), options)).toEqual([]);
  });

  it("against an old run, counts a new SonarQube finding as new but not a new linter finding", () => {
    const now = snapshot([finding("eslint", "a.ts", 1, "readability", "HIGH", "no-var"), finding("sonar", "b.ts", 2, "bug", "HIGH", "S1")],
      ["eslint", "sonar"]);
    expect(ValidPr.problems(snapshot([]), now, options)).toEqual(["new sonar finding S1 in b.ts:2"]);
  });

  it("counts a new finding only for the sources the reference measured", () => {
    const now = snapshot([finding("eslint", "a.ts", 1, "readability", "HIGH", "no-var"), finding("ruff", "c.py", 3, "readability", "HIGH", "E1")],
      ["eslint", "ruff", "sonar"]);
    expect(ValidPr.problems(snapshot([], ["eslint", "sonar"]), now, options)).toEqual(["new eslint finding no-var in a.ts:1"]);
  });
});

describe("CleanupRun.leftForLater (ADR 0014)", () => {
  const run = (level: CleanupLevel, findings: Finding[]) => CleanupRun.start(
    { id: "r1", repository: "shop", workspace: "/w", branch: "b", baseBranch: "main", baseline: snapshot(findings), level });

  it("leaves the MEDIUM and LOW findings the level left out for later, never INFO and never HIGH", () => {
    const findings = [
      finding("sonar", "a.ts", 1, "maintainability", "HIGH", "S1"), finding("sonar", "a.ts", 2, "maintainability", "MEDIUM", "S2"),
      finding("sonar", "a.ts", 3, "maintainability", "LOW", "S3"), finding("sonar", "a.ts", 4, "maintainability", "INFO", "S4"),
      finding("eslint", "a.ts", 5, "readability", "MEDIUM", "E1"), finding("eslint", "a.ts", 6, "readability", "INFO", "E2"),
      finding("gitleaks", "a.ts", 7, "security", "LOW", "G1"),
    ];
    expect(run("high", findings).leftForLater.map((f) => f.rule)).toEqual(["S2", "S3", "E1"]);
    expect(run("medium", findings).leftForLater.map((f) => f.rule)).toEqual(["S3"]);
    expect(run("verbose", findings).leftForLater).toEqual([]);
  });
});

describe("MeasureWorkspace with linters (ADR 0014)", () => {
  class FakeGates implements ICleanupGateFactory {
    constructor(private readonly sources: IFindingSource[]) {}
    forRun(): CleanupGates {
      const tests = { kind: "vitest" as const, evaluate: () => Promise.resolve(new EvaluationResult("vitest", true, "1/1 passed")) };
      return { evaluators: [tests], findingSources: this.sources, release: () => Promise.resolve(undefined) };
    }
  }

  it("installs the profiles before the linters run, skips a linter that does not apply and records the sources that ran", async () => {
    const workspace = tempDir();
    writeFileSync(path.join(workspace, "package.json"), "{}\n");
    const profile = path.join(workspace, ".aisdlc", "profiles", "typescript", "eslint.config.mjs");
    const eslint = new FakeSource("eslint", [finding("eslint", "src/a.ts", 1, "readability", "HIGH", "no-var")], true, () => {
      if (!existsSync(profile)) throw new Error(`${profile} was not installed`);
    });
    const ruff = new FakeSource("ruff", [finding("ruff", "a.py", 1)], false);
    const sonar = new FakeSource("sonar", [finding("sonar", "src/a.ts", 2, "bug", "HIGH", "S1")]);
    const measure = new MeasureWorkspace({ restore: () => Promise.resolve() }, new FakeGates([eslint, ruff, sonar]),
      { emit: () => undefined }, shippedProfiles());

    const measured = await measure.execute("r1", workspace);
    expect(existsSync(profile)).toBe(true);
    expect(measured.sources).toEqual(["eslint", "sonar"]);
    expect(measured.findings.map((f) => `${f.source} ${f.rule}`)).toEqual(["eslint no-var", "sonar S1"]);
    expect([eslint.calls, ruff.calls, sonar.calls]).toEqual([1, 0, 1]);
  });

  it("installs nothing for a workspace without a known language", async () => {
    const workspace = tempDir();
    const measure = new MeasureWorkspace({ restore: () => Promise.resolve() }, new FakeGates([]), { emit: () => undefined },
      shippedProfiles());
    expect((await measure.execute("r1", workspace)).sources).toEqual([]);
    expect(existsSync(path.join(workspace, ".aisdlc", "profiles"))).toBe(false);
  });
});

describe("RunEvaluations with linters (ADR 0014)", () => {
  let db: PostgresDatabase;
  let store: PostgresSolutionStore;
  const ON_HOST = { sandbox: { ensureAvailable: () => Promise.resolve() }, restorer: { restore: () => Promise.resolve() } };
  const passing = { kind: "xunit" as const, evaluate: () => Promise.resolve(new EvaluationResult("xunit", true, "2/2 passed")) };

  beforeEach(() => {
    db = testDatabase();
    store = new PostgresSolutionStore(db);
  });

  afterEach(async () => { await db.close(); });

  it("blocks on a linter finding, ignores a linter that does not apply and does not read gitleaks", async () => {
    const solution = await new ProposeSolution(store).execute("migrate", "Migrate", "diff");
    const eslint = new FakeSource("eslint", [finding("eslint", "src/a.ts", 1, "readability", "HIGH", "no-var")], true);
    const ruff = new FakeSource("ruff", [finding("ruff", "a.py", 1, "readability", "HIGH", "E1")], false);
    const gitleaks = new FakeSource("gitleaks", [finding("gitleaks", "src/b.ts", 1, "security", "HIGH", "generic-api-key")]);
    const sonar = new FakeSource("sonar");
    const evaluate = new RunEvaluations(tempDir(), store,
      () => ({ evaluators: [passing], findingSources: [eslint, ruff, gitleaks, sonar] }), ON_HOST, fixLoopFor({ db }),
      mirrorWithRemote(), shippedProfiles());

    const outcome = await evaluate.execute(solution.id, "shop");
    expect(outcome.loop.kind).toBe("fix-required");
    expect(outcome.blocking.map((b) => `${b.finding.source} ${b.finding.rule}`)).toEqual(["eslint no-var"]);
    expect(outcome.problems).toEqual([]);
    expect([eslint.calls, ruff.calls, gitleaks.calls, sonar.calls]).toEqual([1, 0, 0, 1]);
    expect((await store.get(solution.id))?.state).toBe("draft");
  });

  it("evaluates a draft whose only open finding comes from a linter that does not apply", async () => {
    const solution = await new ProposeSolution(store).execute("migrate", "Migrate", "diff");
    const ruff = new FakeSource("ruff", [finding("ruff", "a.py", 1, "readability", "HIGH", "E1")], false);
    const evaluate = new RunEvaluations(tempDir(), store, () => ({ evaluators: [passing], findingSources: [ruff] }), ON_HOST,
      fixLoopFor({ db }), mirrorWithRemote(), shippedProfiles());
    expect((await evaluate.execute(solution.id, "shop")).loop.kind).toBe("clean");
    expect((await store.get(solution.id))?.state).toBe("evaluated");
  });
});

describe("ContainerGateFactory (ADR 0014)", () => {
  const runner: IProcessRunner = { run: () => Promise.resolve({ exitCode: 0, stdout: "", stderr: "" }) };
  const http = (() => Promise.reject(new Error("no SonarQube in this test"))) as typeof fetch;
  const factory = new ContainerGateFactory({ offline: runner, online: runner, scanner: runner },
    new SonarClient({ hostUrl: "http://sonar.test", token: "t" }, http), shippedProfiles());

  it("reads the linters and the profile check first, then SonarQube and the other tools", () => {
    const names = ["roslyn", "eslint", "ruff", "mypy", "profile", "sonar", "gitleaks", "npm-audit", "dotnet-vulnerable"];
    expect(factory.forRun("r1").findingSources.map((s) => s.name)).toEqual(names);
    expect(factory.forRun("s1", "solution").findingSources.map((s) => s.name)).toEqual(names);
  });
});
