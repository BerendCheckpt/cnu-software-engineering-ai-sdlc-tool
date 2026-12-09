import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { CoverageReportFile } from "../../../ports/interfaces/evaluation/CoverageReportFile.js";
import type { ICoverageReport } from "../../../ports/interfaces/evaluation/ICoverageReport.js";
import type { IProcessRunner } from "../../../ports/interfaces/process/IProcessRunner.js";
import { AISDLC_DIR } from "../../../shared/constants/workspace/AISDLC_DIR.js";

const REPORT = `${AISDLC_DIR}/coverage/lcov.info`;
const SHELL = /[&|;<>`$()]/;

/**
 * Line and branch coverage of a project on the built-in test runner, as lcov for SonarQube. It runs the project's own
 * `test` script command, when that is one `node ... --test ...` command, with Node's coverage and an lcov reporter
 * next to the spec one. Failing tests still leave a report: the test gate judges the tests, this only measures them.
 * In the container the workspace is /work, which is also where the scanner reads the report's file paths.
 */
export class NodeTestCoverage implements ICoverageReport {
  constructor(private readonly runner: IProcessRunner) {}

  async produce(workspace: string): Promise<CoverageReportFile | undefined> {
    const args = this.nodeArgs(workspace);
    if (!args) return undefined;
    mkdirSync(path.join(workspace, AISDLC_DIR, "coverage"), { recursive: true });
    // Node's own options go first: after the first file or glob it reads everything as an argument for the tests.
    await this.runner.run(process.execPath, [
      "--experimental-test-coverage",
      "--test-reporter=spec", "--test-reporter-destination=stdout",
      "--test-reporter=lcov", `--test-reporter-destination=${REPORT}`,
      ...args,
    ], workspace);
    const report = path.join(workspace, REPORT);
    return existsSync(report) && statSync(report).size > 0 ? { language: "javascript", path: REPORT } : undefined;
  }

  /** The arguments after `node` in the test script, or undefined when it is not one plain `node --test` command. */
  private nodeArgs(workspace: string): string[] | undefined {
    const manifest = path.join(workspace, "package.json");
    if (!existsSync(manifest)) return undefined;
    const script = (JSON.parse(readFileSync(manifest, "utf8")) as { scripts?: Record<string, string> }).scripts?.test ?? "";
    if (SHELL.test(script)) return undefined;
    const [program, ...args] = script.trim().split(/\s+/).map((t) => t.replace(/^(["'])(.*)\1$/, "$2"));
    return program === "node" && args.includes("--test") ? args : undefined;
  }
}
