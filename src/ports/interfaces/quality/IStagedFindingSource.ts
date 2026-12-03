import type { StageReport } from "../../../domain/interfaces/quality/StageReport.js";
import type { IFindingSource } from "../cleanup/IFindingSource.js";

/** Runs the stages in order and stops after the first one with findings; later stages are reported as not run. */
export interface IStagedFindingSource extends IFindingSource {
  /** What each stage did in the last `collect`. */
  report(): readonly StageReport[];
}
