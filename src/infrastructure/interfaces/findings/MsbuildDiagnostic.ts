/** One compiler or analyzer diagnostic from an MSBuild console line. */
export interface MsbuildDiagnostic {
  file: string;
  line?: number;
  level: "error" | "warning";
  code: string;
  message: string;
}
