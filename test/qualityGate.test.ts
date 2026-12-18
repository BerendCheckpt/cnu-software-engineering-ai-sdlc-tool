import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { QualityRenderer } from "../src/adapters/classes/render/QualityRenderer.js";
import { appPaths, createApp } from "../src/adapters/composition.js";
import { dispatch } from "../src/adapters/helpers/cli/dispatch.js";
import { parse } from "../src/adapters/helpers/cli/parse.js";
import type { App } from "../src/adapters/types/composition/App.js";
import { RunQualityCheck } from "../src/application/classes/quality/RunQualityCheck.js";
import type { QualityResult } from "../src/application/interfaces/quality/QualityResult.js";
import { EvaluationResult } from "../src/domain/classes/evaluation/EvaluationResult.js";
import { QualityGate } from "../src/domain/classes/quality/QualityGate.js";
import { QualityPolicy } from "../src/domain/classes/quality/QualityPolicy.js";
import { isGated } from "../src/domain/helpers/quality/isGated.js";
import type { Finding } from "../src/domain/interfaces/cleanup/Finding.js";
import type { StageReport } from "../src/domain/interfaces/quality/StageReport.js";
import { DependencyRestorer } from "../src/infrastructure/classes/cleanup/DependencyRestorer.js";
import { SonarClient } from "../src/infrastructure/classes/evaluation/SonarClient.js";
import { ScannedSonarSource } from "../src/infrastructure/classes/findings/ScannedSonarSource.js";
import { StagedFindingSource } from "../src/infrastructure/classes/findings/StagedFindingSource.js";
import { ExecFileRunner } from "../src/infrastructure/classes/process/ExecFileRunner.js";
import { ContainerQualityRunFactory } from "../src/infrastructure/classes/quality/ContainerQualityRunFactory.js";
import { FileProfileSource } from "../src/infrastructure/classes/quality/FileProfileSource.js";
import { GitWorkingTreeSnapshot } from "../src/infrastructure/classes/workspace/GitWorkingTreeSnapshot.js";
import { coverageReportPaths } from "../src/infrastructure/helpers/evaluation/coverageReportPaths.js";
import { loadQualityPolicy } from "../src/infrastructure/helpers/quality/loadQualityPolicy.js";
import { removeTree } from "../src/infrastructure/helpers/workspace/removeTree.js";
import type { IFindingSource } from "../src/ports/interfaces/cleanup/IFindingSource.js";
import type { IEvaluator } from "../src/ports/interfaces/evaluation/IEvaluator.js";
import type { IProcessRunner } from "../src/ports/interfaces/process/IProcessRunner.js";
import type { IQualityRunFactory } from "../src/ports/interfaces/quality/IQualityRunFactory.js";
import type { IStagedFindingSource } from "../src/ports/interfaces/quality/IStagedFindingSource.js";
import type { IWorkspaceSnapshot } from "../src/ports/interfaces/workspace/IWorkspaceSnapshot.js";
import { defined, gitRepo, tempDir, testDatabase } from "./helpers.js";

const finding = (severity: string, source = "sonar", file = "src/a.ts", rule = "S1"): Finding =>
  ({ source, rule, category: "maintainability", severity, file, line: 1, message: `${rule} in ${file}` });

const zeroTolerance = () => new QualityPolicy(["BLOCKER", "HIGH", "MEDIUM", "LOW"], [], 3);

/** A finding source; with `applies` set it is a linter. Counts its calls. */
class FakeSource implements IFindingSource {
  calls = 0;
  appliesTo?: (workspace: string) => boolean;
  constructor(
    readonly name: string,
    private readonly found: Finding[] | Error = [],
    private readonly notSeen: string[] = [],
    applies?: boolean,
  ) {
    if (applies !== undefined) this.appliesTo = () => applies;
  }
  collect(): Promise<Finding[]> {
    this.calls++;
    return this.found instanceof Error ? Promise.reject(this.found) : Promise.resolve(this.found);
  }
  limitations(): string[] {
    return this.notSeen;
  }
}

describe("the quality policy gates SonarQube and linter findings", () => {
  it("knows which sources it judges, case-insensitively", () => {
    expect(["sonar", "Sonar", "roslyn", "ESLint", "ruff", "MYPY", "gitleaks", "npm-audit"]
      .map((source) => isGated(finding("HIGH", source)))).toEqual([true, true, true, true, true, true, false, false]);
  });

  it("blocks everything but INFO under zero tolerance, and leaves gitleaks to the clean-up rules", () => {
    const policy = zeroTolerance();
    const findings = [finding("BLOCKER"), finding("CRITICAL", "eslint"), finding("MAJOR", "roslyn"), finding("minor", "ruff"),
      finding("INFO", "mypy"), finding("odd"), finding("HIGH", "gitleaks")];
    expect(policy.blocking(findings).map((f) => `${f.source}:${f.severity}`))
      .toEqual(["sonar:BLOCKER", "eslint:CRITICAL", "roslyn:MAJOR", "ruff:minor"]);
    expect(policy.reported(findings)).toEqual([]);
  });

  it("never reports a severity that also blocks, and refuses a bad number of attempts", () => {
    const policy = new QualityPolicy(["HIGH"], ["HIGH", "low"], 0);
    expect(policy.reported([finding("HIGH"), finding("LOW", "eslint")]).map((f) => f.severity)).toEqual(["LOW"]);
    expect(() => new QualityPolicy([], [], -1)).toThrow(/maxFixAttempts/);
    expect(() => new QualityPolicy([], [], 1.5)).toThrow(/maxFixAttempts/);
  });

  it("loads zero tolerance from the shipped config, from the defaults, and from an empty file", () => {
    const empty = path.join(tempDir(), "quality.yaml");
    writeFileSync(empty, "");
    for (const file of [path.resolve("config", "quality.yaml"), path.join(tempDir(), "missing.yaml"), empty]) {
      const policy = loadQualityPolicy(file);
      expect(policy.maxFixAttempts).toBe(3);
      expect(policy.blocking(["BLOCKER", "HIGH", "MEDIUM", "LOW", "INFO"].map((s) => finding(s))).map((f) => f.severity))
        .toEqual(["BLOCKER", "HIGH", "MEDIUM", "LOW"]);
      expect(policy.reported([finding("INFO"), finding("LOW")])).toEqual([]);
    }
  });

  it("lets a config file leave MEDIUM and LOW out, but never BLOCKER or HIGH, and never counts INFO", () => {
    const file = path.join(tempDir(), "quality.yaml");
    writeFileSync(file, "sonar:\n  blockingSeverities: [blocker, High]\n  reportedSeverities: [MEDIUM]\n  maxFixAttempts: 1\n");
    const policy = loadQualityPolicy(file);
    const findings = ["BLOCKER", "HIGH", "MEDIUM", "LOW"].map((s) => finding(s, "eslint"));
    expect([policy.maxFixAttempts, policy.blocking(findings).map((f) => f.severity), policy.reported(findings).map((f) => f.severity)])
      .toEqual([1, ["BLOCKER", "HIGH"], ["MEDIUM"]]);

    for (const [sonar, error] of [
      ["blockingSeverities: [BLOCKER]\n  reportedSeverities: [HIGH]", /must include BLOCKER and HIGH/],
      ["blockingSeverities: [HIGH, MEDIUM, LOW]", /must include BLOCKER and HIGH/],
      ["blockingSeverities: [BLOCKER, HIGH, INFO]", /INFO never blocks/],
      ["reportedSeverities: [info]", /INFO is always ignored/],
    ] as const) {
      writeFileSync(file, `sonar:\n  ${sonar}\n`);
      expect(() => loadQualityPolicy(file), sonar).toThrow(error);
    }
  });
});

describe("QualityGate", () => {
  const gate = new QualityGate(zeroTolerance());
  const ran = (stage: "lint" | "sonar", findings: Finding[] = []): StageReport => ({ stage, ran: true, findings });

  it("passes when every stage ran, nothing blocks and nothing was left unseen", () => {
    expect(gate.evaluate([ran("lint"), ran("sonar")], [])).toEqual({ passed: true, blocking: [], notRun: [], limitations: [] });
  });

  it("lets INFO and non-gated findings through", () => {
    const verdict = gate.evaluate([ran("lint", [finding("INFO", "mypy")]), ran("sonar", [finding("HIGH", "gitleaks")])], []);
    expect(verdict.passed).toBe(true);
    expect(verdict.blocking).toEqual([]);
  });

  it("fails on a single LOW finding of any stage", () => {
    const low = finding("LOW", "ruff");
    const verdict = gate.evaluate([ran("lint"), ran("sonar", [low])], []);
    expect([verdict.passed, verdict.blocking]).toEqual([false, [low]]);
  });

  it("fails closed when a stage did not run", () => {
    const verdict = gate.evaluate([ran("lint"), { stage: "sonar", ran: false, findings: [] }], []);
    expect([verdict.passed, verdict.notRun]).toEqual([false, ["sonar"]]);
  });

  it("fails on any limitation, and copies the list", () => {
    const limitations = ["hotspots: no permission"];
    const verdict = gate.evaluate([ran("lint"), ran("sonar")], limitations);
    expect([verdict.passed, verdict.limitations]).toEqual([false, ["hotspots: no permission"]]);
    expect(verdict.limitations).not.toBe(limitations);
  });

  it("lets the engineer's level leave a MEDIUM finding out, but never a HIGH one", () => {
    const medium = finding("MEDIUM", "roslyn");
    const high = finding("HIGH", "eslint");
    expect(gate.evaluate([ran("lint"), ran("sonar", [medium])], [], "high")).toMatchObject({ passed: true, blocking: [] });
    expect(gate.evaluate([ran("lint"), ran("sonar", [medium])], [])).toMatchObject({ passed: false, blocking: [medium] });
    expect(gate.evaluate([ran("lint"), ran("sonar", [medium])], [], "medium")).toMatchObject({ passed: false, blocking: [medium] });
    expect(gate.evaluate([ran("lint"), ran("sonar", [high])], [], "high")).toMatchObject({ passed: false, blocking: [high] });
  });

  it("leaves LOW out at level medium, and still fails closed at any level", () => {
    const low = finding("LOW", "ruff");
    expect(gate.evaluate([ran("lint"), ran("sonar", [low])], [], "medium").passed).toBe(true);
    expect(gate.evaluate([ran("lint"), { stage: "sonar", ran: false, findings: [] }], [], "high").passed).toBe(false);
    expect(gate.evaluate([ran("lint"), ran("sonar")], ["hotspots: no permission"], "high").passed).toBe(false);
  });
});

describe("StagedFindingSource", () => {
  const workspace = tempDir();

  it("does not run SonarQube after lint findings, and reports it as not run", async () => {
    const eslint = new FakeSource("eslint", [finding("HIGH", "eslint")], ["eslint: none"], true);
    const sonar = new FakeSource("sonar", [finding("HIGH")], ["sonar: hotspots"]);
    const staged = new StagedFindingSource([{ name: "lint", sources: [eslint] }, { name: "sonar", sources: [sonar] }]);

    expect((await staged.collect(workspace)).map((f) => f.source)).toEqual(["eslint"]);
    expect(sonar.calls).toBe(0);
    expect(staged.report()).toEqual([
      { stage: "lint", ran: true, findings: [finding("HIGH", "eslint")] },
      { stage: "sonar", ran: false, findings: [] },
    ]);
    expect(staged.limitations()).toEqual(["eslint: none"]);
  });

  it("lets SonarQube run after lint findings that do not block, and returns the findings of every stage", async () => {
    const mypy = new FakeSource("mypy", [finding("INFO", "mypy"), finding("MEDIUM", "mypy")], [], true);
    const sonar = new FakeSource("sonar", [finding("LOW")], []);
    const blocksAtHigh = (f: Finding) => f.severity === "HIGH" || f.severity === "BLOCKER";
    const staged = new StagedFindingSource([{ name: "lint", sources: [mypy] }, { name: "sonar", sources: [sonar] }], blocksAtHigh);

    expect((await staged.collect(workspace)).map((f) => `${f.source}:${f.severity}`)).toEqual(["mypy:INFO", "mypy:MEDIUM", "sonar:LOW"]);
    expect(sonar.calls).toBe(1);
    expect(staged.report().map((r) => [r.stage, r.ran])).toEqual([["lint", true], ["sonar", true]]);
  });

  it("runs SonarQube once the linters are clean, and skips linters that do not apply", async () => {
    const ruff = new FakeSource("ruff", [], [], true);
    const roslyn = new FakeSource("roslyn", [finding("HIGH", "roslyn")], ["roslyn: skipped"], false);
    const sonar = new FakeSource("sonar", [finding("INFO")], ["sonar: hotspots"]);
    const staged = new StagedFindingSource([{ name: "lint", sources: [ruff, roslyn] }, { name: "sonar", sources: [sonar] }]);

    expect(await staged.collect(workspace)).toEqual([finding("INFO")]);
    expect([ruff.calls, roslyn.calls, sonar.calls]).toEqual([1, 0, 1]);
    expect(staged.report().map((r) => [r.stage, r.ran, r.findings.length])).toEqual([["lint", true, 0], ["sonar", true, 1]]);
    expect(staged.limitations()).toEqual(["sonar: hotspots"]);
  });

  it("returns nothing when every stage is clean, and starts afresh on every collect", async () => {
    const sonar = new FakeSource("sonar");
    const staged = new StagedFindingSource([{ name: "lint", sources: [] }, { name: "sonar", sources: [sonar] }]);
    expect(await staged.collect(workspace)).toEqual([]);
    expect(await staged.collect(workspace)).toEqual([]);
    expect(staged.report()).toHaveLength(2);
    expect(sonar.calls).toBe(2);
  });

  it("rejects when a source throws, so findings never look fixed", async () => {
    const staged = new StagedFindingSource([
      { name: "lint", sources: [new FakeSource("mypy", new Error("mypy failed: crash"), [], true)] },
      { name: "sonar", sources: [new FakeSource("sonar")] },
    ]);
    await expect(staged.collect(workspace)).rejects.toThrow(/mypy failed: crash/);
  });
});

describe("ScannedSonarSource", () => {
  const scanner = (result: EvaluationResult): IEvaluator => ({ kind: "sonar", evaluate: () => Promise.resolve(result) });
  const issue = finding("MEDIUM");

  it("refuses to pass without a real scan", async () => {
    const issues = new FakeSource("sonar", [issue]);
    const source = new ScannedSonarSource(scanner(EvaluationResult.skipped("sonar", "SONAR_TOKEN is not set")), issues);
    await expect(source.collect("ws")).rejects.toThrow(/did not scan.*SONAR_TOKEN is not set/);
    expect(issues.calls).toBe(0);
  });

  it("makes a failed scan or server-side gate a HIGH finding, before the issues", async () => {
    const source = new ScannedSonarSource(scanner(new EvaluationResult("sonar", false, "quality gate ERROR")),
      new FakeSource("sonar", [issue], ["hotspots: no permission"]));
    const found = await source.collect("ws");
    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({ source: "sonar", rule: "quality-gate", severity: "HIGH", file: "" });
    expect(defined(found[0]).message).toContain("quality gate ERROR");
    expect(found[1]).toBe(issue);
    expect(source.limitations()).toEqual(["hotspots: no permission"]);
  });

  it("reports a scan that created no project by the scanner's own error, not by the failed issue read", async () => {
    const failing: IFindingSource = {
      name: "sonar",
      collect: () => Promise.reject(new Error("SonarQube answered 404 for /api/hotspots/search (project k): Project 'k' not found")),
    };
    const source = new ScannedSonarSource(scanner(new EvaluationResult("sonar", false, "scan failed: ERROR Error during SonarScanner execution")), failing);
    const found = await source.collect("ws");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ source: "sonar", rule: "quality-gate", severity: "HIGH" });
    expect(defined(found[0]).message).toContain("scan failed: ERROR Error during SonarScanner execution");
    expect(defined(found[0]).message).toContain("Project 'k' not found");
  });

  it("still fails loudly when the issues of a passed scan cannot be read", async () => {
    const failing: IFindingSource = { name: "sonar", collect: () => Promise.reject(new Error("SonarQube answered 500")) };
    const source = new ScannedSonarSource(scanner(new EvaluationResult("sonar", true, "quality gate OK")), failing);
    await expect(source.collect("ws")).rejects.toThrow("SonarQube answered 500");
  });

  it("returns only the issues of a passed scan", async () => {
    const source = new ScannedSonarSource(scanner(new EvaluationResult("sonar", true, "quality gate OK")),
      { name: "sonar", collect: () => Promise.resolve([issue]) });
    expect(await source.collect("ws")).toEqual([issue]);
    expect(source.limitations()).toEqual([]);
  });
});

describe("ContainerQualityRunFactory", () => {
  const sonarServer = () => {
    const urls: string[] = [];
    const http = ((url: string) => {
      urls.push(url);
      return Promise.resolve(new Response(JSON.stringify({
        projectStatus: { status: "OK" }, component: { measures: [] }, issues: [], hotspots: [],
      })));
    }) as typeof fetch;
    return { urls, client: new SonarClient({ hostUrl: "http://sonar.test", token: "t" }, http) };
  };
  const runner: IProcessRunner = { run: () => Promise.resolve({ exitCode: 0, stdout: "", stderr: "" }) };
  const profiles = new FileProfileSource(path.resolve("config", "quality", "profiles"));

  it("deletes no SonarQube project when the sonar stage did not run", async () => {
    const { urls, client } = sonarServer();
    const run = new ContainerQualityRunFactory({ offline: runner, online: runner, scanner: runner }, client, profiles)
      .forRun("abc", () => true);
    const workspace = tempDir();
    writeFileSync(path.join(workspace, "package.json"), "{}");
    expect((await run.source.collect(workspace)).map((f) => f.rule)).toEqual(["aisdlc/eslint-packages-missing"]);
    expect(await run.release()).toBeUndefined();
    expect(urls).toEqual([]);
  });

  it("deletes the run's own project after a scan", async () => {
    const { urls, client } = sonarServer();
    const run = new ContainerQualityRunFactory({ offline: runner, online: runner, scanner: runner }, client, profiles)
      .forRun("abc", () => true);
    expect(await run.source.collect(tempDir())).toEqual([]);
    expect(run.source.report().map((r) => r.ran)).toEqual([true, true]);
    expect(await run.release()).toBeUndefined();
    expect(urls.filter((u) => u.includes("/api/projects/delete"))).toEqual(["http://sonar.test/api/projects/delete?project=aisdlc-quality-abc"]);
  });
});

describe("GitWorkingTreeSnapshot", () => {
  const snapshot = new GitWorkingTreeSnapshot(new ExecFileRunner());

  it("copies the working tree as git sees it, without ignored files, deleted files or .git", async () => {
    const repo = gitRepo(tempDir(), "shop", {
      ".gitignore": "node_modules/\n.env\n", "src/a.ts": "committed\n", "gone.txt": "old\n",
    });
    writeFileSync(path.join(repo, "src", "a.ts"), "edited\n");
    writeFileSync(path.join(repo, "src", "new.ts"), "untracked\n");
    mkdirSync(path.join(repo, "node_modules"));
    writeFileSync(path.join(repo, "node_modules", "x.js"), "ignored\n");
    writeFileSync(path.join(repo, ".env"), "SECRET=1\n");
    rmSync(path.join(repo, "gone.txt"));

    const target = path.join(tempDir(), "copy");
    await snapshot.copy(repo, target);
    expect(readFileSync(path.join(target, "src", "a.ts"), "utf8")).toBe("edited\n");
    expect(readFileSync(path.join(target, "src", "new.ts"), "utf8")).toBe("untracked\n");
    expect(existsSync(path.join(target, ".gitignore"))).toBe(true);
    for (const left of ["node_modules", ".env", "gone.txt", ".git"]) expect(existsSync(path.join(target, left))).toBe(false);
    expect(existsSync(path.join(repo, "gone.txt"))).toBe(false);
    expect(existsSync(path.join(repo, ".env"))).toBe(true);

    expect(await snapshot.remove(target)).toBeUndefined();
    expect(existsSync(target)).toBe(false);
    expect(await snapshot.remove(target)).toBeUndefined();
  });

  it("refuses a folder that is not a git repository", async () => {
    await expect(snapshot.copy(tempDir(), path.join(tempDir(), "copy"))).rejects.toThrow(/not a git repository/);
  });

  it("copies the coverage reports sonar-project.properties names, even when git ignores them", async () => {
    const root = tempDir();
    const repo = gitRepo(root, "shop", {
      ".gitignore": "lcov.info\ncoverage.xml\nreports/\n.env\n",
      "sonar-project.properties": [
        "sonar.javascript.lcov.reportPaths=lcov.info",
        "sonar.python.coverage.reportPaths=coverage.xml, reports\\py.xml ,missing.xml",
        "sonar.cs.opencover.reportsPaths=**/coverage.opencover.xml",
        "sonar.coverageReportPaths=../outside.xml",
        "sonar.sources=.env",
      ].join("\n"),
    });
    for (const file of ["lcov.info", "coverage.xml", "reports/py.xml", "reports/other.xml", ".env"]) {
      mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
      writeFileSync(path.join(repo, file), `${file}\n`);
    }
    writeFileSync(path.join(root, "outside.xml"), "outside\n");

    const target = path.join(tempDir(), "copy");
    await snapshot.copy(repo, target);
    for (const copied of ["lcov.info", "coverage.xml", "reports/py.xml"]) {
      expect(readFileSync(path.join(target, copied), "utf8")).toBe(`${copied}\n`);
    }
    for (const left of [".env", "reports/other.xml", "missing.xml", "outside.xml", path.join("..", "outside.xml")]) {
      expect(existsSync(path.join(target, left))).toBe(false);
    }
  });
});

describe("coverageReportPaths", () => {
  it("takes the plain paths of every coverage report setting, and nothing else", () => {
    const properties = new Map([
      ["sonar.javascript.lcov.reportPaths", "lcov.info"],
      ["SONAR.PYTHON.COVERAGE.REPORTPATHS", "coverage.xml,./lcov.info, sub\\cov.xml"],
      ["sonar.coverage.jacoco.xmlReportPaths", "build/jacoco.xml"],
      ["sonar.cs.opencover.reportsPaths", "**/coverage.opencover.xml"],
      ["sonar.go.coverage.reportPaths", "/abs/cover.out,C:\\abs\\cover.out,../up.out,."],
      ["sonar.eslint.reportPaths", "eslint.json"],
      ["sonar.sources", "src"],
    ]);
    expect(coverageReportPaths(properties)).toEqual(["lcov.info", "coverage.xml", "sub/cov.xml", "build/jacoco.xml"]);
    expect(coverageReportPaths(new Map())).toEqual([]);
  });
});

describe("removeTree", () => {
  it("deletes a folder with links in it without a shell, and leaves what the links point to", () => {
    const outside = tempDir();
    writeFileSync(path.join(outside, "keep.txt"), "keep\n");
    const target = path.join(tempDir(), "copy");
    mkdirSync(path.join(target, ".venv", "bin"), { recursive: true });
    writeFileSync(path.join(target, ".venv", "bin", "python"), "x\n");
    symlinkSync(outside, path.join(target, ".venv", "lib"), process.platform === "win32" ? "junction" : "dir");

    removeTree(target);
    expect(existsSync(target)).toBe(false);
    expect(readFileSync(path.join(outside, "keep.txt"), "utf8")).toBe("keep\n");
  });
});

describe("DependencyRestorer", () => {
  it("restores the locked Python packages with uv, and fails when uv fails", async () => {
    const workspace = tempDir();
    writeFileSync(path.join(workspace, "uv.lock"), "");
    const calls: string[] = [];
    const answer = (exitCode: number): IProcessRunner => ({
      run: (command, args) => { calls.push([command, ...args].join(" ")); return Promise.resolve({ exitCode, stdout: "", stderr: "lock is stale" }); },
    });
    await new DependencyRestorer(answer(0)).restore(workspace);
    expect(calls).toEqual(["uv sync --frozen"]);
    await expect(new DependencyRestorer(answer(2)).restore(workspace)).rejects.toThrow(/uv sync failed: lock is stale/);
  });
});

describe("RunQualityCheck", () => {
  const setup = (options: { findings?: Finding[]; reports?: StageReport[]; fail?: Error; note?: string; leftover?: string; releaseFails?: boolean }) => {
    const work = tempDir();
    const log = { copied: [] as string[], removed: [] as string[], runIds: [] as string[], released: 0, steps: [] as string[] };
    const snapshot: IWorkspaceSnapshot = {
      copy: (_repository, target) => {
        mkdirSync(target, { recursive: true });
        writeFileSync(path.join(target, "a.ts"), "x");
        log.copied.push(target);
        return Promise.resolve();
      },
      remove: (target) => {
        rmSync(target, { recursive: true, force: true });
        log.removed.push(target);
        return Promise.resolve(options.leftover);
      },
    };
    const source: IStagedFindingSource = {
      name: "quality",
      collect: () => options.fail ? Promise.reject(options.fail) : Promise.resolve(options.findings ?? []),
      report: () => options.reports ?? [{ stage: "lint", ran: true, findings: options.findings ?? [] }, { stage: "sonar", ran: true, findings: [] }],
      limitations: () => [],
    };
    const runs: IQualityRunFactory = {
      forRun: (id) => {
        log.runIds.push(id);
        return {
          source,
          release: () => {
            log.released++;
            return options.releaseFails ? Promise.reject(new Error("SonarQube unreachable")) : Promise.resolve(options.note);
          },
        };
      },
    };
    const check = new RunQualityCheck(work, snapshot, { ensureAvailable: () => Promise.resolve() },
      { restore: () => Promise.resolve() }, runs, new FileProfileSource(path.resolve("config", "quality", "profiles")),
      new QualityGate(zeroTolerance()),
      { emit: (step, status) => { log.steps.push(`${step}:${status}`); } });
    return { check, log, work };
  };

  const expectRemoved = (log: { copied: string[]; removed: string[]; runIds: string[] }, work: string) => {
    const expected = path.join(work, "quality", defined(log.runIds[0], "run id"));
    expect(log.copied).toEqual([expected]);
    expect(log.removed).toEqual([expected]);
    expect(existsSync(expected)).toBe(false);
  };

  it("passes a clean repository and removes the copy", async () => {
    const { check, log, work } = setup({});
    const result = await check.execute("C:/repo");
    expect([result.repository, result.verdict.passed, result.releaseNote]).toEqual(["C:/repo", true, undefined]);
    expect("releaseNote" in result).toBe(false);
    expect(result.reports).toHaveLength(2);
    expect(log.released).toBe(1);
    expect(log.steps).toContain("quality gate:done");
    expectRemoved(log, work);
  });

  it("fails on a blocking finding, passes the release note on, and removes the copy", async () => {
    const low = finding("LOW", "eslint");
    const { check, log, work } = setup({
      findings: [low], note: "Delete the SonarQube project by hand.",
      reports: [{ stage: "lint", ran: true, findings: [low] }, { stage: "sonar", ran: false, findings: [] }],
    });
    const result = await check.execute("repo");
    expect([result.verdict.passed, result.verdict.blocking, result.verdict.notRun]).toEqual([false, [low], ["sonar"]]);
    expect(result.releaseNote).toBe("Delete the SonarQube project by hand.");
    expect(log.steps).toContain("quality gate:failed");
    expectRemoved(log, work);
  });

  it("releases and removes the copy when a stage throws, and rethrows", async () => {
    const { check, log, work } = setup({ fail: new Error("ruff failed: boom") });
    await expect(check.execute("repo")).rejects.toThrow(/ruff failed: boom/);
    expect(log.released).toBe(1);
    expectRemoved(log, work);
  });

  it("keeps the stage's error when the clean-up after it fails too", async () => {
    const { check, log, work } = setup({ fail: new Error("ruff failed: boom"), releaseFails: true });
    await expect(check.execute("repo")).rejects.toThrow(/ruff failed: boom/);
    expect(log.released).toBe(1);
    expectRemoved(log, work);
  });

  it("reports a copy it could not remove without hiding the verdict", async () => {
    const { check, log } = setup({ leftover: "Could not remove the copy. Delete it by hand." });
    expect((await check.execute("repo")).verdict.passed).toBe(true);
    expect(log.steps).toContain("remove copy:failed");
  });
});

describe("QualityRenderer", () => {
  const renderer = new QualityRenderer();
  const result = (blocking: Finding[], reports: StageReport[], extra: Partial<QualityResult> = {}): QualityResult => ({
    repository: "C:/repo",
    verdict: { passed: blocking.length === 0 && reports.every((r) => r.ran), blocking, notRun: reports.filter((r) => !r.ran).map((r) => r.stage), limitations: [] },
    reports,
    ...extra,
  });

  it("shows PASSED with the stages", () => {
    const text = renderer.result(result([], [{ stage: "lint", ran: true, findings: [] }, { stage: "sonar", ran: true, findings: [finding("INFO")] }]));
    expect(text.split("\n")).toEqual(["Quality gate: PASSED for C:/repo", "  lint: ran, 0 findings", "  sonar: ran, 1 finding"]);
  });

  it("shows FAILED, a stage that did not run, limitations and the release note", () => {
    const high = finding("HIGH", "eslint", "src/b.ts", "no-eval");
    const text = renderer.result({
      ...result([high], [{ stage: "lint", ran: true, findings: [high] }, { stage: "sonar", ran: false, findings: [] }],
        { releaseNote: "Delete the project by hand." }),
    });
    expect(text).toContain("Quality gate: FAILED for C:/repo");
    expect(text).toContain("  sonar: not run, an earlier stage is not clean");
    expect(text).toContain("HIGH eslint src/b.ts:1 [no-eval] no-eval in src/b.ts");
    expect(text).toContain("sonar still has to run");
    expect(text).toContain("Delete the project by hand.");

    const limited = renderer.result({ ...result([], [{ stage: "lint", ran: true, findings: [] }]),
      verdict: { passed: false, blocking: [], notRun: [], limitations: ["hotspots: no permission"] } });
    expect(limited).toContain("  not seen: hotspots: no permission");
  });

  it("shows at most 10 findings per file", () => {
    const many = Array.from({ length: 12 }, (_, i) => finding("LOW", "ruff", "app/a.py", `R${String(i)}`));
    const lines = renderer.result(result(many, [{ stage: "lint", ran: true, findings: many }])).split("\n");
    expect(lines.filter((l) => l.startsWith("LOW ruff"))).toHaveLength(10);
    expect(lines).toContain("  and 2 more in app/a.py");
    // The two hidden findings are counted once, not again as "not shown".
    expect(lines.some((l) => l.includes("more blocking findings"))).toBe(false);
  });

  it("shows at most 60 findings in all", () => {
    const many = Array.from({ length: 70 }, (_, i) => finding("MEDIUM", "roslyn", `src/F${String(Math.floor(i / 5))}.cs`));
    const lines = renderer.result(result(many, [{ stage: "lint", ran: true, findings: many }])).split("\n");
    expect(lines.filter((l) => l.startsWith("MEDIUM roslyn"))).toHaveLength(60);
    expect(lines).toContain("10 more blocking findings in other files.");
    expect(lines.some((l) => l.includes("more in"))).toBe(false);
  });

  it("counts a file the 60 cap cut in half once, with all of its hidden findings", () => {
    const many = [
      ...Array.from({ length: 54 }, (_, i) => finding("LOW", "ruff", `app/f${String(Math.floor(i / 9))}.py`)),
      ...Array.from({ length: 12 }, () => finding("LOW", "ruff", "app/last.py")),
    ];
    const lines = renderer.result(result(many, [{ stage: "lint", ran: true, findings: many }])).split("\n");
    expect(lines.filter((l) => l.startsWith("LOW ruff"))).toHaveLength(60);
    expect(lines).toContain("  and 6 more in app/last.py");
    expect(lines.some((l) => l.includes("more blocking findings"))).toBe(false);
  });
});

describe("aisdlc quality check", () => {
  let app: App | undefined;
  afterEach(async () => { await app?.close(); app = undefined; });

  let home: string;
  let repo: string;
  beforeEach(() => {
    home = tempDir();
    cpSync(path.resolve("config"), path.join(home, "config"), { recursive: true });
    repo = gitRepo(tempDir(), "shop", { "src/a.ts": "export const a = 1;\n" });
  });

  const appWith = (findings: Finding[], sonarFindings: Finding[] = []) => {
    const seen: string[] = [];
    const qualityRuns: IQualityRunFactory = {
      forRun: (_id, blocks) => ({
        source: new StagedFindingSource([
          { name: "lint", sources: [{ name: "eslint", collect: (workspace) => {
            seen.push(readFileSync(path.join(workspace, "src", "a.ts"), "utf8"));
            return Promise.resolve(findings);
          } }] },
          { name: "sonar", sources: [new FakeSource("sonar", sonarFindings)] },
        ], blocks),
        release: () => Promise.resolve(undefined),
      }),
    };
    app = createApp(appPaths(home), {
      database: testDatabase(),
      cleanup: {
        sandbox: { ensureAvailable: () => Promise.resolve() }, restorer: { restore: () => Promise.resolve() }, formatters: [],
        gates: { forRun: () => ({ evaluators: [], findingSources: [], release: () => Promise.resolve(undefined) }) },
        qualityRuns,
      },
    });
    return { app, seen };
  };

  const run = (target: App, argv: string[]) => {
    const { command, args } = parse(argv);
    return dispatch(target, defined(command, "command"), args, undefined);
  };

  it("exits 0 when the gate passes, on a copy of the working tree", async () => {
    const { app: target, seen } = appWith([]);
    const result = await run(target, ["quality", "check", repo]);
    expect(result.exitCode).toBe(0);
    expect(result.text).toContain("Quality gate: PASSED");
    expect(seen).toEqual(["export const a = 1;\n"]);
  });

  it("exits 1 when the gate fails", async () => {
    const { app: target } = appWith([finding("LOW", "eslint")]);
    const result = await run(target, ["quality", "check", repo]);
    expect(result.exitCode).toBe(1);
    expect(result.text).toContain("Quality gate: FAILED");
    expect(result.text).toContain("sonar: not run");
  });

  it("with --severity high, passes when only a MEDIUM SonarQube finding is open", async () => {
    const { app: target } = appWith([], [finding("MEDIUM")]);
    const result = await run(target, ["quality", "check", repo, "--severity", "high"]);
    expect(result.exitCode).toBe(0);
    expect(result.text).toContain("Quality gate: PASSED");
  });

  it("without --severity, fails on that MEDIUM SonarQube finding", async () => {
    const { app: target } = appWith([], [finding("MEDIUM")]);
    expect((await run(target, ["quality", "check", repo])).exitCode).toBe(1);
  });

  it("with --severity high, passes when only a MEDIUM linter finding is open", async () => {
    // The level leaves the MEDIUM finding out, so it must not stop SonarQube from running either.
    const { app: target } = appWith([finding("MEDIUM", "eslint")]);
    const result = await run(target, ["quality", "check", repo, "--severity", "high"]);
    expect(result.text).not.toContain("sonar: not run");
    expect(result.exitCode).toBe(0);
  });

  it("with --severity high, exits 1 when a HIGH finding is open", async () => {
    const { app: target } = appWith([], [finding("HIGH", "sonar", "src/a.ts", "S2068")]);
    const result = await run(target, ["quality", "check", repo, "--severity", "high"]);
    expect(result.exitCode).toBe(1);
    expect(result.text).toContain("Quality gate: FAILED");
  });

  it("refuses an unknown --severity", async () => {
    const { app: target } = appWith([]);
    await expect(run(target, ["quality", "check", repo, "--severity", "low"])).rejects.toThrow(/Unknown severity level low/);
  });

  it("explains its usage for an unknown action", async () => {
    const { app: target } = appWith([]);
    await expect(run(target, ["quality", "foo"])).rejects.toThrow(/Use: quality check/);
  });
});
