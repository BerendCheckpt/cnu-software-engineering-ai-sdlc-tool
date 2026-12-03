import type { TableCopy } from "./TableCopy.js";

/** Copies an older knowledge store into the current one, table by table, without changing the source. */
export interface IKnowledgeCopier {
  copy(): Promise<TableCopy[]>;
}
