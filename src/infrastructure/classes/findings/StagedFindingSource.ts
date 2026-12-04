import type { Finding } from "../../../domain/interfaces/cleanup/Finding.js";
import type { StageReport } from "../../../domain/interfaces/quality/StageReport.js";
import type { IFindingSource } from "../../../ports/interfaces/cleanup/IFindingSource.js";
import { isLinter } from "../../../ports/helpers/quality/isLinter.js";
import type { IStagedFindingSource } from "../../../ports/interfaces/quality/IStagedFindingSource.js";
import type { QualityStage } from "../../../ports/interfaces/quality/QualityStage.js";

/**
 * Linters first, SonarQube after (ADR 0014). A stage's sources run together; after a stage with blocking findings
 * the later stages do not run, and say so in `report()`, so the gate fails closed instead of passing on a partial look.
 * A source that throws stops the whole check: returning fewer findings than exist would make them look fixed.
 */
export class StagedFindingSource implements IStagedFindingSource {
  readonly name = "quality";
  private reports: StageReport[] = [];
  private ran: IFindingSource[] = [];

  /** `blocks`: findings that make the later stages wait; by default every finding does. */
  constructor(
    private readonly stages: readonly QualityStage[],
    private readonly blocks: (finding: Finding) => boolean = () => true,
  ) {}

  async collect(workspace: string): Promise<Finding[]> {
    this.reports = [];
    this.ran = [];
    const all: Finding[] = [];
    for (const [index, stage] of this.stages.entries()) {
      const sources = stage.sources.filter((s) => !isLinter(s) || s.appliesTo(workspace));
      this.ran.push(...sources);
      const found = (await Promise.all(sources.map((s) => s.collect(workspace)))).flat();
      this.reports.push({ stage: stage.name, ran: true, findings: found });
      all.push(...found);
      // INFO, and MEDIUM or LOW the engineer left out, never hold SonarQube back.
      if (found.some((f) => this.blocks(f))) {
        this.reports.push(...this.stages.slice(index + 1).map((s) => ({ stage: s.name, ran: false, findings: [] })));
        return all;
      }
    }
    return all;
  }

  limitations(): string[] {
    return this.ran.flatMap((s) => s.limitations?.() ?? []);
  }

  report(): readonly StageReport[] {
    return this.reports;
  }
}
