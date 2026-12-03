import type { CleanupBatch } from "../../../domain/classes/cleanup/CleanupBatch.js";
import type { CleanupRun } from "../../../domain/classes/cleanup/CleanupRun.js";

export interface ICleanupStore {
  saveRun(run: CleanupRun): Promise<void>;
  run(id: string): Promise<CleanupRun | undefined>;
  /** The run of this repository on this branch, if there ever was one. */
  runOnBranch(repository: string, branch: string): Promise<CleanupRun | undefined>;
  saveBatch(batch: CleanupBatch): Promise<void>;
  batches(runId: string): Promise<CleanupBatch[]>;
}
