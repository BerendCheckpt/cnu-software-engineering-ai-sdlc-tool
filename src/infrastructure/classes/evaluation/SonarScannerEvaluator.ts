import { existsSync } from "node:fs";
import path from "node:path";
import { EvaluationResult } from "../../../domain/classes/evaluation/EvaluationResult.js";
import type { CoverageReportFile } from "../../../ports/interfaces/evaluation/CoverageReportFile.js";
import type { ICoverageReport } from "../../../ports/interfaces/evaluation/ICoverageReport.js";
import type { IEvaluator } from "../../../ports/interfaces/evaluation/IEvaluator.js";
import type { IProcessRunner } from "../../../ports/interfaces/process/IProcessRunner.js";
import type { ProcessResult } from "../../../ports/interfaces/process/ProcessResult.js";
import { AISDLC_DIR } from "../../../shared/constants/workspace/AISDLC_DIR.js";
import { toolFailure } from "../../../shared/helpers/process/toolFailure.js";
import { hasDotnetProject } from "../../../shared/helpers/workspace/hasDotnetProject.js";
import { sonarResult } from "../../helpers/evaluation/sonarResult.js";
import { readSonarProperties } from "../../helpers/evaluation/readSonarProperties.js";
import { reachableFromContainer } from "../../helpers/process/reachableFromContainer.js";
import type { SonarClient } from "./SonarClient.js";

const SCAN_TIMEOUT_MS = 15 * 60_000;

/** Dependencies, build output and aisdlc's own files: never scanned. */
const EXCLUDED = ["**/node_modules/**", ".aisdlc/**", "**/dist/**", "**/coverage/**"];

/**
 * Test code, left out of the coverage figure only: it is still scanned for issues. Node's coverage leaves test files
 * out of its own report, so SonarQube would otherwise count every test line as uncovered code.
 */
const TEST_FILES = ["**/test/**", "**/tests/**", "**/__tests__/**", "**/*.test.*", "**/*.spec.*",
  "**/test_*.py", "**/*_test.py", "**/conftest.py"];

/**
 * Scans the workspace into its own SonarQube project on the existing server, then reads that project's quality
 * gate. A project per clean-up run works on every SonarQube edition, and never touches the team's own project.
 *
 * The runner is a container with network access and `SONAR_TOKEN` passed by name, so the token never appears in a
 * host argument. .NET projects use the SonarScanner for .NET image (`scan-dotnet`: begin, build, end); everything
 * else uses the generic scanner, which first gets the coverage reports `coverage` produces: without them SonarQube
 * counts every line as uncovered, and a gate on coverage can never pass.
 */
export class SonarScannerEvaluator implements IEvaluator {
  readonly kind = "sonar" as const;

  constructor(
    private readonly runner: IProcessRunner,
    private readonly client: SonarClient,
    private readonly projectKey: string,
    private readonly coverage: readonly ICoverageReport[] = [],
  ) {}

  async evaluate(workspace: string): Promise<EvaluationResult> {
    if (!this.client.configured) return EvaluationResult.skipped(this.kind, "SONAR_HOST_URL or SONAR_TOKEN is not set");
    const server = reachableFromContainer(this.client.hostUrl);
    const scan = this.isDotnetOnly(workspace)
      ? await this.runner.run("scan-dotnet", [this.projectKey, server], workspace, SCAN_TIMEOUT_MS)
      : await this.scanGeneric(workspace, server);
    try {
      return await sonarResult(this.client, this.projectKey);
    } catch (error) {
      if (scan.exitCode !== 0) return new EvaluationResult(this.kind, false, toolFailure("scan", scan.stderr, 500));
      throw error;
    }
  }

  private async scanGeneric(workspace: string, server: string): Promise<ProcessResult> {
    const reports: CoverageReportFile[] = [];
    for (const coverage of this.coverage) {
      const report = await coverage.produce(workspace);
      if (report) reports.push(report);
    }
    const paths = (language: CoverageReportFile["language"]) => reports.filter((r) => r.language === language).map((r) => r.path);
    const javascript = paths("javascript");
    const python = paths("python");
    return this.runner.run("sonar-scanner", [
      ...(javascript.length ? [`-Dsonar.javascript.lcov.reportPaths=${javascript.join(",")}`] : []),
      ...(python.length ? [`-Dsonar.python.coverage.reportPaths=${python.join(",")}`] : []),
      `-Dsonar.projectKey=${this.projectKey}`,
      // The address is not a secret; the token still only travels in the environment.
      `-Dsonar.host.url=${server}`,
      ...this.sourceArgs(workspace),
      `-Dsonar.coverage.exclusions=${TEST_FILES.join(",")}`,
      `-Dsonar.working.directory=${path.join(workspace, AISDLC_DIR, "scannerwork")}`,
      // Waits until the server has processed the analysis, so the gate read below is this analysis's.
      "-Dsonar.qualitygate.wait=true",
      "-Dsonar.qualitygate.timeout=600",
    ], workspace, SCAN_TIMEOUT_MS);
  }

  /**
   * Which files are main code. A command-line setting overrides the repository's `sonar-project.properties`, so the
   * repository's own `sonar.sources` is kept: `.` next to its `sonar.tests` would index every test file twice, which
   * fails the scan. Without either, the whole repository is the source; with only tests, their folders are left out.
   */
  private sourceArgs(workspace: string): string[] {
    const own = readSonarProperties(workspace);
    if (own.get("sonar.sources")) return [`-Dsonar.exclusions=${EXCLUDED.join(",")}`];
    const tests = (own.get("sonar.tests") ?? "").split(",").map((t) => t.trim().replace(/^\.\//, "").replace(/\/$/, ""))
      .filter((t) => t && t !== ".").map((t) => `${t}/**`);
    return ["-Dsonar.sources=.", `-Dsonar.exclusions=${[...EXCLUDED, ...tests].join(",")}`];
  }

  private isDotnetOnly(workspace: string): boolean {
    return !existsSync(path.join(workspace, "package.json")) && hasDotnetProject(workspace);
  }
}
