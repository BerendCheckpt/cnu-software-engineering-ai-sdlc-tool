import { CleanupRun } from "../../../domain/classes/cleanup/CleanupRun.js";
import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import type { ICleanupStore } from "../../../ports/interfaces/cleanup/ICleanupStore.js";

/** The stored clean-up run, or a DomainError when there is none with this id. */
export async function requireRun(store: ICleanupStore, id: string): Promise<CleanupRun> {
  const run = await store.run(id);
  if (!run) throw new DomainError(`No clean-up ${id}.`);
  return run;
}
