import type { Finding } from "../../../domain/interfaces/cleanup/Finding.js";
import type { IFindingSource } from "../../../ports/interfaces/cleanup/IFindingSource.js";
import type { IEvaluator } from "../../../ports/interfaces/evaluation/IEvaluator.js";

/**
 * The second quality stage (ADR 0014): scan, then read the open issues and hotspots of that scan. It never passes
 * without a real scan: an unconfigured SonarQube fails, and a failed scan or server-side quality gate is a finding.
 */
export class ScannedSonarSource implements IFindingSource {
  readonly name = "sonar";

  constructor(private readonly scanner: IEvaluator, private readonly issues: IFindingSource) {}

  limitations(): string[] {
    return this.issues.limitations?.() ?? [];
  }

  async collect(workspace: string): Promise<Finding[]> {
    const scan = await this.scanner.evaluate(workspace);
    if (scan.isSkipped) throw new Error(`SonarQube did not scan: ${scan.digest}`);
    const found = await this.issues.collect(workspace);
    if (scan.passed) return found;
    return [{
      source: this.name, rule: "quality-gate", category: "maintainability", severity: "HIGH", file: "",
      message: `The SonarQube scan or quality gate failed: ${scan.digest}`,
    }, ...found];
  }
}
