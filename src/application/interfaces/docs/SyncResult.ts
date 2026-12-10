/** What `sync-documentation` did, or would do in a dry run, by source id. */
export interface SyncResult {
  dryRun: boolean;
  /** Archived pages split into sections again, with their section anchors. */
  rechunked: { id: string; chunks: number }[];
  /** Pages only the search index held, written to `knowledge/docs` from their sections. Never downloaded again. */
  archivedFromCache: string[];
  /** Pages in the search index that `config/sources.yaml` no longer lists; archived first, then taken out. */
  removedFromCache: string[];
  /** Missing pages whose download now waits for a person to approve it. */
  requested: { id: string; approvalId: string }[];
  /** Missing pages downloaded because a person had already approved them. */
  downloaded: { id: string; chunks: number }[];
  /** In a dry run: the missing pages that would be requested. */
  missing: string[];
  /** Ids that are not in `config/sources.yaml`. */
  unknown: string[];
  failed: { id: string; error: string }[];
}
