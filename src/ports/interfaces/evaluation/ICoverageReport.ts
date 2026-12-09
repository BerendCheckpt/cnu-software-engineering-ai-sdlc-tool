import type { CoverageReportFile } from "./CoverageReportFile.js";

/** Produces a test coverage report for SonarQube in the workspace. */
export interface ICoverageReport {
  /** The report that was written, or undefined when there is none. */
  produce(workspace: string): Promise<CoverageReportFile | undefined>;
}
