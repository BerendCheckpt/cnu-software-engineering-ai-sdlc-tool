/** A coverage report in the workspace, and the language SonarQube reads it for. */
export interface CoverageReportFile {
  /** `javascript`: lcov; `python`: coverage.py XML. */
  readonly language: "javascript" | "python";
  /** Relative to the workspace, with forward slashes. */
  readonly path: string;
}
