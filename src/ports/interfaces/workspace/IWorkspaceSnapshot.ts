/** Copies a repository's working tree, as the engineer has it now, into a folder the checks may change freely. */
export interface IWorkspaceSnapshot {
  copy(repository: string, target: string): Promise<void>;
  /** Removes the copy again. Never throws: it returns a note when something had to be left behind. */
  remove(target: string): Promise<string | undefined>;
}
