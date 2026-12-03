import { CleanupBatch } from "../../../domain/classes/cleanup/CleanupBatch.js";
import { CleanupRun } from "../../../domain/classes/cleanup/CleanupRun.js";
import type { ICleanupStore } from "../../../ports/interfaces/cleanup/ICleanupStore.js";
import { requireRun } from "../../helpers/cleanup/requireRun.js";

export class CleanupStatus {
  constructor(private readonly store: ICleanupStore) {}

  async execute(runId: string): Promise<{ run: CleanupRun; batches: CleanupBatch[] }> {
    const run = await requireRun(this.store, runId);
    return { run, batches: await this.store.batches(runId) };
  }
}
