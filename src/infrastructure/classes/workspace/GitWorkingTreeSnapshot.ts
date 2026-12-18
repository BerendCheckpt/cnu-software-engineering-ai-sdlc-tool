import { copyFileSync, existsSync, lstatSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import type { IProcessRunner } from "../../../ports/interfaces/process/IProcessRunner.js";
import type { IWorkspaceSnapshot } from "../../../ports/interfaces/workspace/IWorkspaceSnapshot.js";
import { errorMessage } from "../../../shared/helpers/errors/errorMessage.js";
import { toolFailure } from "../../../shared/helpers/process/toolFailure.js";
import { coverageReportPaths } from "../../helpers/evaluation/coverageReportPaths.js";
import { readSonarProperties } from "../../helpers/evaluation/readSonarProperties.js";
import { removeTree } from "../../helpers/workspace/removeTree.js";

/**
 * The working tree as git sees it, uncommitted changes included: tracked files plus new files that are not ignored.
 * Ignored files (node_modules, bin, obj, .env, .venv) and the .git folder stay behind, so the checks restore their
 * own packages for Linux and never see a secret the repository ignores. The one exception: the coverage reports the
 * repository's own `sonar-project.properties` names are copied even when git ignores them, because they are
 * generated, so a repository often ignores them, and SonarQube needs them. The repository itself is only read.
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
    const files = new Set(listed.stdout.split("\0").filter(Boolean));
    for (const report of coverageReportPaths(readSonarProperties(repository))) files.add(report);
    for (const file of files) {
      const from = path.join(repository, file);
      // Listed but deleted in the working tree, a report not written yet, or a link: the working tree is what gets checked.
      if (!existsSync(from) || !lstatSync(from).isFile()) continue;
      const to = path.join(target, file);
      mkdirSync(path.dirname(to), { recursive: true });
      copyFileSync(from, to);
    }
  }

  /**
   * Tools in Linux containers leave Linux symlinks in the copy (a Python `.venv`). On Windows those are reparse
   * points `rmSync` cannot stat, so `removeTree` unlinks what `rmSync` could not, without a shell.
   */
  remove(target: string): Promise<string | undefined> {
    try {
      rmSync(target, { recursive: true, force: true });
    } catch (error) {
      try {
        removeTree(target);
      } catch {
        // The message below names the first failure, which says why.
      }
      if (existsSync(target)) return Promise.resolve(`Could not remove ${target}: ${errorMessage(error)}. Delete it by hand.`);
    }
    return Promise.resolve(undefined);
  }
}
