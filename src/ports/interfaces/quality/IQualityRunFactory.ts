import type { QualityRun } from "./QualityRun.js";

/** Builds the linters and the SonarQube stage for one quality check. */
export interface IQualityRunFactory {
  forRun(id: string): QualityRun;
}
