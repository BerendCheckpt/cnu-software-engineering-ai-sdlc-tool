import type { IStagedFindingSource } from "./IStagedFindingSource.js";

/** The quality stages for one check, which has its own SonarQube project. */
export interface QualityRun {
  source: IStagedFindingSource;
  /** Removes what the check created on outside servers; returns a note when a human has to finish that. */
  release(): Promise<string | undefined>;
}
