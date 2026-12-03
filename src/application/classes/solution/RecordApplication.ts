import type { Application } from "../../../domain/interfaces/knowledge/Application.js";
import type { ISolutionStore } from "../../../ports/interfaces/solution/ISolutionStore.js";
import { requireSolution } from "../../helpers/solution/requireSolution.js";

/** Records where a solution has been applied, so later suggestions can show it. */
export class RecordApplication {
  constructor(private readonly store: ISolutionStore) {}

  async execute(application: Application): Promise<void> {
    await requireSolution(this.store, application.solutionId);
    await this.store.saveApplication(application);
  }
}
