import type { DocSource } from "../../../domain/interfaces/docs/DocSource.js";

/** A page in the search index, with when it was downloaded. */
export interface IndexedDocSource extends DocSource {
  fetchedAt: string;
}
