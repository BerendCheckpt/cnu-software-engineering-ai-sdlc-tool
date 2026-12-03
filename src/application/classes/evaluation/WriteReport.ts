import path from "node:path";
import { PathGuard } from "../../../domain/classes/security/PathGuard.js";
import type { IReportWriter } from "../../../ports/interfaces/evaluation/IReportWriter.js";
import type { IFixLoopStore } from "../../../ports/interfaces/quality/IFixLoopStore.js";
import type { ISolutionStore } from "../../../ports/interfaces/solution/ISolutionStore.js";
import { latestPerKind } from "../../../shared/helpers/evaluation/latestPerKind.js";
import { writeTextFile } from "../../../shared/helpers/workspace/writeTextFile.js";
import { subjectOf } from "../../helpers/evaluation/subjectOf.js";
import { requireSolution } from "../../helpers/solution/requireSolution.js";

/** Writes the combined report that goes into the pull request: `work/<solutionId>/report.md`. */
export class WriteReport {
  private readonly work: PathGuard;

  constructor(
    workRoot: string,
    private readonly store: ISolutionStore,
    private readonly writer: IReportWriter,
    private readonly fixLoops?: IFixLoopStore,
  ) {
    this.work = new PathGuard(workRoot);
  }

  async execute(solutionId: string, summary?: string): Promise<{ path: string; markdown: string }> {
    const solution = await requireSolution(this.store, solutionId);
    const last = (await this.fixLoops?.get(subjectOf(solution.id)))?.last;
    const evaluations = await this.store.evaluations(solution.id);
    const markdown = this.writer.render(solution, latestPerKind(evaluations), summary,
      last ? [...last.blocking, ...last.reported] : undefined);
    const file = path.join(this.work.resolve(solution.id), "report.md");
    writeTextFile(file, markdown);
    return { path: file, markdown };
  }
}
