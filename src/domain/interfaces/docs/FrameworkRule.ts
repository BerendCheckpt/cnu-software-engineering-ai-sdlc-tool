/** When a documentation framework of `config/sources.yaml` applies to a finding. */
export interface FrameworkRule {
  /** The languages whose findings it documents. */
  languages: string[];
  /** A part of the repository's stack it needs, such as `aspnetcore`; without one it applies to every repository. */
  requires?: string;
  /** The part of the stack whose major version picks its documentation version, such as `dotnet`. */
  versionFrom?: string;
}
