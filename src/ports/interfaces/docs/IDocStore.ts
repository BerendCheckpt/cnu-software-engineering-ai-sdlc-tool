import type { DocChunk } from "../../../domain/interfaces/docs/DocChunk.js";
import type { DocScope } from "../../../domain/interfaces/docs/DocScope.js";
import type { DocSource } from "../../../domain/interfaces/docs/DocSource.js";
import type { IndexedDocSource } from "./IndexedDocSource.js";

/**
 * The search index of the downloaded documentation. Since ADR 0017 it is a cache: `config/sources.yaml` and the
 * archived pages under `knowledge/docs` can rebuild every row of it.
 */
export interface IDocStore {
  /** `fetchedAt` is when the page was downloaded: now, unless an archived page is chunked again. */
  replaceChunks(source: DocSource, chunks: DocChunk[], fetchedAt?: string): Promise<void>;
  hasSource(sourceId: string): Promise<boolean>;
  /** Without scopes every page is searched; with an empty list nothing is, so nothing is found. */
  search(terms: string[], limit: number, scopes?: readonly DocScope[]): Promise<DocChunk[]>;
  chunksOf(sourceId: string): Promise<DocChunk[]>;
  /** Every page in the index. */
  sources(): Promise<IndexedDocSource[]>;
  /** Takes a page and its sections out of the index. */
  removeSource(sourceId: string): Promise<void>;
}
