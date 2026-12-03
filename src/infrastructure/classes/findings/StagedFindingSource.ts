import type { Finding } from "../../../domain/interfaces/cleanup/Finding.js";
import type { StageReport } from "../../../domain/interfaces/quality/StageReport.js";
import type { IFindingSource } from "../../../ports/interfaces/cleanup/IFindingSource.js";
import type { ILinter } from "../../../ports/interfaces/quality/ILinter.js";
import type { IStagedFindingSource } from "../../../ports/interfaces/quality/IStagedFindingSource.js";
import type { QualityStage } from "../../../ports/interfaces/quality/QualityStage.js";

function isLinter(source: IFindingSource): source is ILinter {
  return "appliesTo" in source && typeof source.appliesTo === "function";
}

/**
 * Linters first, SonarQube after (ADR 0014). A stage's sources run together; after a stage with findings the later
 * stages do not run, and say so in `report()`, so the gate fails closed instead of passing on a partial look.
 * A source that throws stops the whole check: returning fewer findings than exist would make them look fixed.
 */
export class StagedFindingSource implements IStagedFindingSource {
  readonly name = "quality";
  private reports: StageReport[] = [];
  private ran: IFindingSource[] = [];

  constructor(private readonly stages: readonly QualityStage[]) {}

  async collect(workspace: string): Promise<Finding[]> {
    this.reports = [];
    this.ran = [];
    for (const [index, stage] of this.stages.entries()) {
      const sources = stage.sources.filter((s) => !isLinter(s) || s.appliesTo(workspace));
      this.ran.push(...sources);
      const found = (await Promise.all(sources.map((s) => s.collect(workspace)))).flat();
      this.reports.push({ stage: stage.name, ran: true, findings: found });
      if (found.length > 0) {
        this.reports.push(...this.stages.slice(index + 1).map((s) => ({ stage: s.name, ran: false, findings: [] })));
        return found;
      }
    }
    return [];
  }

  limitations(): string[] {
    return this.ran.flatMap((s) => s.limitations?.() ?? []);
  }

  report(): readonly StageReport[] {
    return this.reports;
  }
}
