/** Produces a test coverage report for SonarQube in the workspace. */
export interface ICoverageReport {
  /** The report's path relative to the workspace, with forward slashes, or undefined when there is none. */
  produce(workspace: string): Promise<string | undefined>;
}
