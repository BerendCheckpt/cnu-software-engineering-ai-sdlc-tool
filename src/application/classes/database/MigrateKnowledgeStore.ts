import type { IKnowledgeCopier } from "../../../ports/interfaces/database/IKnowledgeCopier.js";
import type { TableCopy } from "../../../ports/interfaces/database/TableCopy.js";

/** Moves the knowledge from the SQLite file into PostgreSQL once (ADR 0016); the file itself is left as it is. */
export class MigrateKnowledgeStore {
  constructor(private readonly copier: IKnowledgeCopier) {}

  execute(): Promise<TableCopy[]> {
    return this.copier.copy();
  }
}
