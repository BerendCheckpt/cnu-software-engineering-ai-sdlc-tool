/**
 * Which pages of `config/sources.yaml` `sync-documentation` works on: the ids given, else the framework (and version)
 * given, else every page with `all`. With none of them, only the pages already downloaded; nothing is requested.
 */
export interface SyncSelection {
  ids?: string[];
  framework?: string;
  version?: string;
  all?: boolean;
  /** Report what would happen and change nothing. */
  dryRun?: boolean;
}
