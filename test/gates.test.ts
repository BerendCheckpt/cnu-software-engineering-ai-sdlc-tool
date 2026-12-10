import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RunEvaluations } from "../src/application/classes/evaluation/RunEvaluations.js";
import { ProposeSolution } from "../src/application/classes/solution/ProposeSolution.js";
import { EvaluationResult } from "../src/domain/classes/evaluation/EvaluationResult.js";
import { AngularTestEvaluator } from "../src/infrastructure/classes/evaluation/AngularTestEvaluator.js";
import { summarize } from "../src/infrastructure/helpers/evaluation/summarize.js";
import { SonarClient } from "../src/infrastructure/classes/evaluation/SonarClient.js";
import { SonarPermissionError } from "../src/infrastructure/classes/evaluation/SonarPermissionError.js";
import { SonarScannerEvaluator } from "../src/infrastructure/classes/evaluation/SonarScannerEvaluator.js";
import { NodeTestEvaluator } from "../src/infrastructure/classes/evaluation/NodeTestEvaluator.js";
import { summarizeNodeTest } from "../src/infrastructure/helpers/evaluation/summarizeNodeTest.js";
import { VitestEvaluator } from "../src/infrastructure/classes/evaluation/VitestEvaluator.js";
import { ContainerProcessRunner } from "../src/infrastructure/classes/process/ContainerProcessRunner.js";
import { RunnerCatalog } from "../src/infrastructure/classes/process/RunnerCatalog.js";
import { PostgresSolutionStore } from "../src/infrastructure/classes/postgres/PostgresSolutionStore.js";
import type { IProcessRunner } from "../src/ports/interfaces/process/IProcessRunner.js";
import type { ProcessResult } from "../src/ports/interfaces/process/ProcessResult.js";
import { fixLoopFor, mirrorWithRemote, shippedProfiles, tempDir, testDatabase } from "./helpers.js";

class RecordingRunner implements IProcessRunner {
  calls: { command: string; args: string[] }[] = [];
  constructor(private readonly result: Partial<ProcessResult> = {}) {}
  run(command: string, args: string[]): Promise<ProcessResult> {
    this.calls.push({ command, args });
    return Promise.resolve({ exitCode: 0, stdout: "", stderr: "", ...this.result });
  }
}

function angularWorkspace(): string {
  const workspace = tempDir();
  writeFileSync(path.join(workspace, "angular.json"), "{}");
  mkdirSync(path.join(workspace, "node_modules", "@angular", "cli", "bin"), { recursive: true });
  writeFileSync(path.join(workspace, "node_modules", "@angular", "cli", "bin", "ng.js"), "");
  return workspace;
}

describe("Angular test gate", () => {
  it("reads Vitest's summary, including the failing tests", () => {
    const output = [
      " \u001b[31mFAIL\u001b[39m  src/app/counter.spec.ts > CounterService > adds the numbers 12ms",
      " Test Files  1 failed | 3 passed (4)",
      "      Tests  1 failed | 11 passed (12)",
    ].join("\n").replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g"), "");
    expect(summarize(output)).toEqual({ total: 12, failed: 1, failing: ["src/app/counter.spec.ts > CounterService > adds the numbers"] });
    expect(summarize("      Tests  12 passed (12)")).toEqual({ total: 12, failed: 0, failing: [] });
    expect(summarize("no summary here")).toBeUndefined();
  });

  it("runs ng test once with the workspace's own CLI", async () => {
    const workspace = angularWorkspace();
    const runner = new RecordingRunner({ stdout: "      Tests  5 passed (5)\n" });
    const result = await new AngularTestEvaluator(runner).evaluate(workspace);
    expect(result).toMatchObject({ kind: "angular", passed: true, digest: "5/5 passed", metrics: { tests: { total: 5, failed: 0 } } });
    expect(runner.calls[0]?.args.slice(1)).toEqual(["test", "--watch=false"]);
    expect(runner.calls[0]?.args[0]).toContain(path.join("@angular", "cli", "bin", "ng.js"));
  });

  it("skips projects that are not Angular, and leaves Angular's Vitest to the Angular gate", async () => {
    expect((await new AngularTestEvaluator(new RecordingRunner()).evaluate(tempDir())).isSkipped).toBe(true);
    const result = await new VitestEvaluator(new RecordingRunner()).evaluate(angularWorkspace());
    expect(result.digest).toMatch(/skipped: Angular project/);
  });
});

function nodeWorkspace(test: string): string {
  const workspace = tempDir();
  writeFileSync(path.join(workspace, "package.json"), JSON.stringify({ scripts: { test } }));
  return workspace;
}

describe("node:test gate", () => {
  it("reads the spec and TAP summaries, including the failing tests", () => {
    const spec = ["✖ refuses a closed slot (0.4ms)", "ℹ tests 12", "ℹ pass 11", "ℹ fail 1", "✖ failing tests:", "✖ refuses a closed slot (0.4ms)"].join("\n");
    expect(summarizeNodeTest(spec)).toEqual({ total: 12, failed: 1, failing: ["refuses a closed slot"] });
    expect(summarizeNodeTest("not ok 3 - parses a stream\n# tests 4\n# fail 1")).toEqual({ total: 4, failed: 1, failing: ["parses a stream"] });
    expect(summarizeNodeTest("no summary")).toBeUndefined();
  });

  it("runs the workspace's test script with node --run when it uses node --test", async () => {
    const runner = new RecordingRunner({ stdout: "ℹ tests 5\nℹ pass 5\nℹ fail 0\n" });
    const result = await new NodeTestEvaluator(runner).evaluate(nodeWorkspace('node --test "test/*.test.mjs"'));
    expect(result).toMatchObject({ kind: "node-test", passed: true, digest: "5/5 passed", metrics: { tests: { total: 5, failed: 0 } } });
    expect(runner.calls[0]?.args).toEqual(["--run", "test"]);
  });

  it("fails on failing tests and skips projects that do not use node --test", async () => {
    const failing = new RecordingRunner({ exitCode: 1, stdout: "✖ adds (1ms)\nℹ tests 2\nℹ fail 1\n" });
    expect(await new NodeTestEvaluator(failing).evaluate(nodeWorkspace("node --test"))).toMatchObject({ passed: false, digest: "1/2 passed; failing: adds" });
    expect((await new NodeTestEvaluator(new RecordingRunner()).evaluate(nodeWorkspace("vitest run"))).isSkipped).toBe(true);
    expect((await new NodeTestEvaluator(new RecordingRunner()).evaluate(tempDir())).isSkipped).toBe(true);
    expect((await new NodeTestEvaluator(new RecordingRunner()).evaluate(angularWorkspace())).isSkipped).toBe(true);
  });
});

describe("SonarQube for JavaScript", () => {
  const client = new SonarClient({ hostUrl: "http://localhost:9000", token: "t" }, () =>
    Promise.resolve(new Response(JSON.stringify({ projectStatus: { status: "OK" }, component: { measures: [] } }), { status: 200 })));
  const scanArgs = async (properties?: string) => {
    const workspace = nodeWorkspace("node --test");
    if (properties !== undefined) writeFileSync(path.join(workspace, "sonar-project.properties"), properties);
    const runner = new RecordingRunner();
    await new SonarScannerEvaluator(runner, client, "aisdlc-quality-x").evaluate(workspace);
    return runner.calls[0]?.args ?? [];
  };
  const argument = (args: string[], key: string) => args.find((a) => a.startsWith(`-D${key}=`));

  it("leaves coverage to SonarQube and the repository: it runs only the scanner and sets no coverage setting", async () => {
    const workspace = nodeWorkspace("node --test");
    writeFileSync(path.join(workspace, "pytest.ini"), "[pytest]\n");
    const runner = new RecordingRunner();
    await new SonarScannerEvaluator(runner, client, "aisdlc-quality-x").evaluate(workspace);
    expect(runner.calls.map((c) => c.command)).toEqual(["sonar-scanner"]);
    const settings = (runner.calls[0]?.args ?? []).map((a) => a.split("=")[0] ?? "");
    expect(settings.filter((s) => /coverage|reportPaths/i.test(s))).toEqual([]);
  });

  it("scans the whole repository as sources when it has no sonar-project.properties", async () => {
    const args = await scanArgs();
    expect(argument(args, "sonar.sources")).toBe("-Dsonar.sources=.");
    expect(argument(args, "sonar.tests")).toBeUndefined();
  });

  it("keeps the repository's own sources and tests apart, so no file is indexed twice", async () => {
    const args = await scanArgs("sonar.projectKey=own\nsonar.sources = src\nsonar.tests=test\n");
    expect(argument(args, "sonar.sources")).toBeUndefined();
    expect(argument(args, "sonar.tests")).toBeUndefined();
    expect(argument(args, "sonar.exclusions")).toBeUndefined();
    expect(argument(args, "sonar.projectKey")).toBe("-Dsonar.projectKey=aisdlc-quality-x");
  });

  it("leaves the repository's test folders out of the sources when it declares only tests", async () => {
    const args = await scanArgs("# tests only\nsonar.tests: test,\\\n  spec\n");
    expect(argument(args, "sonar.sources")).toBe("-Dsonar.sources=.");
    const excluded = argument(args, "sonar.exclusions")?.split("=")[1]?.split(",") ?? [];
    expect(excluded).toEqual(expect.arrayContaining(["**/node_modules/**", "test/**", "spec/**"]));
  });

  it("scans the whole repository when its sonar-project.properties declares neither", async () => {
    const args = await scanArgs("sonar.projectKey=own\n");
    expect(argument(args, "sonar.sources")).toBe("-Dsonar.sources=.");
  });
});

describe("SonarQube errors", () => {
  const answering = (status: number, body: string) => new SonarClient({ hostUrl: "http://localhost:9000", token: "secret-t" },
    () => Promise.resolve(new Response(body, { status })));

  it("names the project and quotes SonarQube's answer", async () => {
    const client = answering(404, '{"errors":[{"msg":"Project \'aisdlc-quality-ab12\' not found"}]}');
    await expect(client.hotspotsToReview("aisdlc-quality-ab12")).rejects.toThrow(
      "SonarQube answered 404 for /api/hotspots/search (project aisdlc-quality-ab12): " +
      '{"errors":[{"msg":"Project \'aisdlc-quality-ab12\' not found"}]}');
  });

  it("keeps a long answer short and on one line, and never shows the token", async () => {
    const client = answering(500, `oops\n${"x".repeat(2000)}`);
    const message = await client.openIssues("p").then(() => "", (e: unknown) => (e as Error).message);
    expect(message).toMatch(/^SonarQube answered 500 for \/api\/issues\/search \(project p\): oops x+…$/);
    expect(message.length).toBeLessThan(700);
    expect(message).not.toContain("secret-t");
  });

  it("still tells a refused token apart", async () => {
    await expect(answering(403, "Insufficient privileges").qualityGate("p")).rejects.toBeInstanceOf(SonarPermissionError);
  });
});

describe("SonarQube for .NET", () => {
  const client = new SonarClient({ hostUrl: "http://localhost:9000", token: "t" }, () =>
    Promise.resolve(new Response(JSON.stringify({ projectStatus: { status: "OK" }, component: { measures: [] } }), { status: 200 })));

  it("scans a .NET repository with begin, build and end in the .NET scanner image", async () => {
    const workspace = tempDir();
    writeFileSync(path.join(workspace, "Counter.slnx"), "<Solution />");
    const runner = new RecordingRunner();
    const result = await new SonarScannerEvaluator(runner, client, "aisdlc-solution-x").evaluate(workspace);
    expect(runner.calls).toEqual([{ command: "scan-dotnet", args: ["aisdlc-solution-x", "http://host.docker.internal:9000"] }]);
    expect(result.passed).toBe(true);
  });

  it("runs the scan script in the locally built image, with a writable home", () => {
    const catalog = new RunnerCatalog(path.resolve("config", "runners.yaml"));
    const args = new ContainerProcessRunner(new RecordingRunner(), catalog, { network: "bridge", passEnvironment: ["SONAR_TOKEN"] })
      .dockerArgs("scan-dotnet", ["k", "u"], tempDir());
    expect(args).toEqual(expect.arrayContaining(["aisdlc/dotnet-sonar:1", "HOME=/tmp", "--entrypoint", "scan-dotnet"]));
  });
});

describe("RunEvaluations in a sandbox", () => {
  it("checks the sandbox and restores packages before any gate, with gates made for the solution", async () => {
    const db = testDatabase();
    const store = new PostgresSolutionStore(db);
    const solution = await new ProposeSolution(store).execute("migrate", "Migrate", "");
    const order: string[] = [];
    const gate = { kind: "xunit" as const, evaluate: () => { order.push("gate"); return Promise.resolve(new EvaluationResult("xunit", true, "1/1 passed")); } };
    const environment = {
      sandbox: { ensureAvailable: () => { order.push("sandbox"); return Promise.resolve(); } },
      restorer: { restore: () => { order.push("restore"); return Promise.resolve(); } },
    };
    let madeFor = "";
    await new RunEvaluations(tempDir(), store, (id) => { madeFor = id; return { evaluators: [gate], findingSources: [] }; }, environment,
      fixLoopFor({ db }), mirrorWithRemote(), shippedProfiles()).execute(solution.id, "shop");
    await db.close();
    expect(order).toEqual(["sandbox", "restore", "gate"]);
    expect(madeFor).toBe(solution.id);
  });
});
