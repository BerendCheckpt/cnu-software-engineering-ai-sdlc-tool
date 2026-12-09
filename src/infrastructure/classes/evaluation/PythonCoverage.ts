import { existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import type { CoverageReportFile } from "../../../ports/interfaces/evaluation/CoverageReportFile.js";
import type { ICoverageReport } from "../../../ports/interfaces/evaluation/ICoverageReport.js";
import type { IProcessRunner } from "../../../ports/interfaces/process/IProcessRunner.js";
import { AISDLC_DIR } from "../../../shared/constants/workspace/AISDLC_DIR.js";

const DATA = `--data-file=${AISDLC_DIR}/coverage/.coverage`;
const REPORT = `${AISDLC_DIR}/coverage/coverage.xml`;

/**
 * Line and branch coverage of a repository's pytest tests, as coverage.py XML for SonarQube. It runs when the
 * repository has a `pytest.ini`, with the pytest and coverage.py pinned in the Python runner image, so a repository
 * whose tests need only the standard library is measured without becoming a Python project. Failing tests still
 * leave a report: the gates judge the tests, this only measures them. The report's paths are relative to /work.
 */
export class PythonCoverage implements ICoverageReport {
  constructor(private readonly runner: IProcessRunner) {}

  async produce(workspace: string): Promise<CoverageReportFile | undefined> {
    if (!existsSync(path.join(workspace, "pytest.ini"))) return undefined;
    mkdirSync(path.join(workspace, AISDLC_DIR, "coverage"), { recursive: true });
    // The root file system is read-only in the runner: no .pytest_cache.
    await this.runner.run("coverage", ["run", "--branch", DATA, "-m", "pytest", "-q", "-p", "no:cacheprovider"], workspace);
    await this.runner.run("coverage", ["xml", DATA, "-o", REPORT], workspace);
    const report = path.join(workspace, REPORT);
    return existsSync(report) && statSync(report).size > 0 ? { language: "python", path: REPORT } : undefined;
  }
}
