import type { GateVerdict } from "../../../domain/interfaces/quality/GateVerdict.js";
import type { StageReport } from "../../../domain/interfaces/quality/StageReport.js";

/** The outcome of one `quality check`. */
export interface QualityResult {
  repository: string;
  verdict: GateVerdict;
  reports: readonly StageReport[];
  /** Set when something the check created outside (a SonarQube project) has to be removed by hand. */
  releaseNote?: string;
}
