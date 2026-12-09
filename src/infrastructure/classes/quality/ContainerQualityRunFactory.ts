import type { Finding } from "../../../domain/interfaces/cleanup/Finding.js";
import type { IProfileSource } from "../../../ports/interfaces/quality/IProfileSource.js";
import type { IQualityRunFactory } from "../../../ports/interfaces/quality/IQualityRunFactory.js";
import type { QualityRun } from "../../../ports/interfaces/quality/QualityRun.js";
import type { GateRunners } from "../../interfaces/cleanup/GateRunners.js";
import type { SonarClient } from "../evaluation/SonarClient.js";
import { NodeTestCoverage } from "../evaluation/NodeTestCoverage.js";
import { PythonCoverage } from "../evaluation/PythonCoverage.js";
import { SonarScannerEvaluator } from "../evaluation/SonarScannerEvaluator.js";
import { DotnetAnalyzerSource } from "../findings/DotnetAnalyzerSource.js";
import { EslintSource } from "../findings/EslintSource.js";
import { MypySource } from "../findings/MypySource.js";
import { ProfileOverrideSource } from "../findings/ProfileOverrideSource.js";
import { RuffSource } from "../findings/RuffSource.js";
import { ScannedSonarSource } from "../findings/ScannedSonarSource.js";
import { SonarIssueSource } from "../findings/SonarIssueSource.js";
import { StagedFindingSource } from "../findings/StagedFindingSource.js";

/**
 * The quality stages of one `quality check`, all in containers (ADR 0008): the linters without network, then the
 * SonarQube scan into a project of its own, which is deleted again afterwards.
 */
export class ContainerQualityRunFactory implements IQualityRunFactory {
  constructor(
    private readonly runners: GateRunners,
    private readonly sonar: SonarClient,
    private readonly profiles: IProfileSource,
  ) {}

  forRun(id: string, blocks: (finding: Finding) => boolean): QualityRun {
    const projectKey = `aisdlc-quality-${id}`;
    const { offline, scanner } = this.runners;
    const source = new StagedFindingSource([
        {
          name: "lint",
          sources: [
            new DotnetAnalyzerSource(offline),
            new EslintSource(offline, Object.keys(this.profiles.profile("typescript").devDependencies)),
            new RuffSource(offline),
            new MypySource(offline),
            new ProfileOverrideSource(),
          ],
        },
        {
          name: "sonar",
          sources: [new ScannedSonarSource(new SonarScannerEvaluator(scanner, this.sonar, projectKey,
            [new NodeTestCoverage(offline), new PythonCoverage(offline)]),
            new SonarIssueSource(this.sonar, projectKey))],
        },
      ], blocks);
    return {
      source,
      release: async () => {
        // No scan, no project: only a SonarQube stage that ran created one.
        const scanned = source.report().some((r) => r.stage === "sonar" && r.ran);
        if (!scanned || !this.sonar.configured) return undefined;
        const deleted = await this.sonar.deleteProject(projectKey).catch(() => false);
        return deleted ? undefined : `Delete the SonarQube project ${projectKey} by hand; the token may not delete it.`;
      },
    };
  }
}
