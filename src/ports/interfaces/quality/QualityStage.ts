import type { StageName } from "../../../domain/types/quality/StageName.js";
import type { IFindingSource } from "../cleanup/IFindingSource.js";

/** One stage of the quality pipeline and the finding sources it runs together. */
export interface QualityStage {
  name: StageName;
  sources: IFindingSource[];
}
