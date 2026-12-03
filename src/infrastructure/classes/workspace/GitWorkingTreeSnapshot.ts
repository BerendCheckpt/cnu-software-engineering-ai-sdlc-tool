import { copyFileSync, existsSync, lstatSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import type { IProcessRunner } from "../../../ports/interfaces/process/IProcessRunner.js";
import type { IWorkspaceSnapshot } from "../../../ports/interfaces/workspace/IWorkspaceSnapshot.js";
import { errorMessage } from "../../../shared/helpers/errors/errorMessage.js";
import { toolFailure } from "../../../shared/helpers/process/toolFailure.js";

/**
 * The working tree as git sees it, uncommitted changes included: tracked files plus new files that are not ignored.
 * Ignored files (node_modules, bin, obj, .env, .venv) and the .git folder stay behind, so the checks restore their
 * own packages for Linux and never see a secret the repository ignores. The repository itself is only read.
 */
export class GitWorkingTreeSnapshot implements IWorkspaceSnapshot {
  constructor(private readonly host: IProcessRunner) {}

  async copy(repository: string, target: string): Promise<void> {
    const listed = await this.host.run("git", ["-C", repository, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], repository);
    if (listed.exitCode !== 0) {
      throw new DomainError(`${repository} is not a git repository, so aisdlc cannot tell which files belong to it. ` +
        toolFailure("git ls-files", listed.stderr));
    }
    mkdirSync(target, { recursive: true });
    for (const file of new Set(listed.stdout.split("\0").filter(Boolean))) {
      const from = path.join(repository, file);
      // Listed but deleted in the working tree, or a link: the working tree is what gets checked.
      if (!existsSync(from) || lstatSync(from).isSymbolicLink()) continue;
      const to = path.join(target, file);
      mkdirSync(path.dirname(to), { recursive: true });
      copyFileSync(from, to);
    }
  }

  /**
   * Tools in Linux containers leave Linux symlinks in the copy (a Python `.venv`). On Windows those are reparse
   * points Node cannot delete, so `rmdir /s /q` removes what `rmSync` could not.
   */
  async remove(target: string): Promise<string | undefined> {
    try {
      rmSync(target, { recursive: true, force: true });
    } catch (error) {
      if (process.platform === "win32") await this.host.run("cmd", ["/d", "/c", "rmdir", "/s", "/q", target], path.dirname(target));
      if (existsSync(target)) return `Could not remove ${target}: ${errorMessage(error)}. Delete it by hand.`;
    }
    return undefined;
  }
}
