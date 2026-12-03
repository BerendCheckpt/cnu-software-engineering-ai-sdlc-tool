import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { QualityGate } from "../../../domain/classes/quality/QualityGate.js";
import type { IDependencyRestorer } from "../../../ports/interfaces/cleanup/IDependencyRestorer.js";
import type { ISandbox } from "../../../ports/interfaces/process/ISandbox.js";
import type { IProgress } from "../../../ports/interfaces/progress/IProgress.js";
import type { IProfileSource } from "../../../ports/interfaces/quality/IProfileSource.js";
import type { IQualityRunFactory } from "../../../ports/interfaces/quality/IQualityRunFactory.js";
import type { IWorkspaceSnapshot } from "../../../ports/interfaces/workspace/IWorkspaceSnapshot.js";
import { AISDLC_DIR } from "../../../shared/constants/workspace/AISDLC_DIR.js";
import { detectLanguages } from "../../../shared/helpers/workspace/detectLanguages.js";
import { profilePath } from "../../../shared/helpers/workspace/profilePath.js";
import { writeTextFile } from "../../../shared/helpers/workspace/writeTextFile.js";
import type { QualityResult } from "../../interfaces/quality/QualityResult.js";

/**
 * `aisdlc quality check` (ADR 0014): the working tree as the engineer has it, copied, its packages restored, then the
 * linters and, once they are clean, SonarQube. The gate is zero tolerance and fails closed. The repository itself is
 * never changed, and the copy is removed afterwards. No model is involved.
 */
export class RunQualityCheck {
  constructor(
    private readonly workFolder: string,
    private readonly snapshot: IWorkspaceSnapshot,
    private readonly sandbox: ISandbox,
    private readonly restorer: IDependencyRestorer,
    private readonly runs: IQualityRunFactory,
    private readonly profiles: IProfileSource,
    private readonly gate: QualityGate,
    private readonly progress: IProgress,
  ) {}

  async execute(repository: string): Promise<QualityResult> {
    await this.sandbox.ensureAvailable();
    const id = randomUUID().slice(0, 8);
    const workspace = path.join(this.workFolder, "quality", id);
    let result: QualityResult;
    try {
      result = await this.check(id, repository, workspace);
    } finally {
      // Never throws, so a leftover folder can never hide the verdict or the error that ended the check.
      const leftover = await this.snapshot.remove(workspace);
      if (leftover) this.progress.emit("remove copy", "failed", leftover);
    }
    return result;
  }

  private async check(id: string, repository: string, workspace: string): Promise<QualityResult> {
    this.progress.emit("copy working tree", "started", repository);
    await this.snapshot.copy(repository, workspace);
    mkdirSync(path.join(workspace, AISDLC_DIR), { recursive: true });
    this.progress.emit("restore packages", "started");
    await this.restorer.restore(workspace);
    // The aisdlc profiles go into the copy; the linters always run with them, whatever the repository configures.
    for (const language of detectLanguages(workspace)) {
      for (const file of this.profiles.profile(language).check) {
        writeTextFile(path.join(workspace, profilePath(language, file.path)), file.content);
      }
    }
    const run = this.runs.forRun(id);
    try {
      this.progress.emit("quality stages", "started", "lint, then sonar");
      await run.source.collect(workspace);
    } catch (error) {
      // The stage's error is what the engineer needs; a failed clean-up must not replace it.
      await run.release().catch(() => undefined);
      throw error;
    }
    const reports = run.source.report();
    const verdict = this.gate.evaluate(reports, run.source.limitations?.() ?? []);
    this.progress.emit("quality gate", verdict.passed ? "done" : "failed", verdict.passed ? "passed" : "failed");
    const releaseNote = await run.release();
    return { repository, verdict, reports, ...(releaseNote ? { releaseNote } : {}) };
  }
}
