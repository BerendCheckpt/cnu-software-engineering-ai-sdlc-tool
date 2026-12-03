import type { Finding } from "../../../domain/interfaces/cleanup/Finding.js";
import type { QualityRun } from "./QualityRun.js";

/** Builds the linters and the SonarQube stage for one quality check. */
export interface IQualityRunFactory {
  /** `blocks`: which findings make the later stages wait (ADR 0014); others are reported but let SonarQube run. */
  forRun(id: string, blocks: (finding: Finding) => boolean): QualityRun;
}
