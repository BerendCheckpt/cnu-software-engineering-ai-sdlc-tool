import type { RepositoryStack } from "../../../domain/interfaces/docs/RepositoryStack.js";

/** Reads what a repository uses from its project files. A file it cannot read leaves its part out; it never throws. */
export interface IStackDetector {
  detect(workspace: string): RepositoryStack;
}
