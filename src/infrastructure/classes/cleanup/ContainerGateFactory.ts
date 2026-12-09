import type { CleanupGates } from "../../../ports/interfaces/cleanup/CleanupGates.js";
import type { ICleanupGateFactory } from "../../../ports/interfaces/cleanup/ICleanupGateFactory.js";
import type { GateRunners } from "../../interfaces/cleanup/GateRunners.js";
import { AngularTestEvaluator } from "../evaluation/AngularTestEvaluator.js";
import { NodeTestCoverage } from "../evaluation/NodeTestCoverage.js";
import { PythonCoverage } from "../evaluation/PythonCoverage.js";
import { NodeTestEvaluator } from "../evaluation/NodeTestEvaluator.js";
import type { SonarClient } from "../evaluation/SonarClient.js";
import { SonarScannerEvaluator } from "../evaluation/SonarScannerEvaluator.js";
import { VitestEvaluator } from "../evaluation/VitestEvaluator.js";
import { XunitEvaluator } from "../evaluation/XunitEvaluator.js";
import type { IProfileSource } from "../../../ports/interfaces/quality/IProfileSource.js";
import { DotnetAnalyzerSource } from "../findings/DotnetAnalyzerSource.js";
import { DotnetVulnerableSource } from "../findings/DotnetVulnerableSource.js";
import { EslintSource } from "../findings/EslintSource.js";
import { GitleaksSource } from "../findings/GitleaksSource.js";
import { MypySource } from "../findings/MypySource.js";
import { NpmAuditSource } from "../findings/NpmAuditSource.js";
import { ProfileOverrideSource } from "../findings/ProfileOverrideSource.js";
import { RuffSource } from "../findings/RuffSource.js";
import { SonarIssueSource } from "../findings/SonarIssueSource.js";

/**
 * The containerized gates for one clean-up run or one solution, each scanned into its own SonarQube project. The
 * linters (with the aisdlc profiles) and the profile check are finding sources next to SonarQube's (ADR 0014); the
 * measurement keeps only the linters that apply to the workspace.
 */
export class ContainerGateFactory implements ICleanupGateFactory {
  constructor(
    private readonly runners: GateRunners,
    private readonly sonar: SonarClient,
    private readonly profiles: IProfileSource,
  ) {}

  forRun(id: string, purpose: "cleanup" | "solution" = "cleanup"): CleanupGates {
    const projectKey = `aisdlc-${purpose}-${id}`;
    const sonarProjectUrl = this.sonar.configured ? this.sonar.projectUrl(projectKey) : undefined;
    return {
      ...(sonarProjectUrl ? { sonarProjectUrl, sonarProject: projectKey } : {}),
      evaluators: [
        new XunitEvaluator(this.runners.offline),
        new VitestEvaluator(this.runners.offline),
        new AngularTestEvaluator(this.runners.offline),
        new NodeTestEvaluator(this.runners.offline),
        new SonarScannerEvaluator(this.runners.scanner, this.sonar, projectKey,
          [new NodeTestCoverage(this.runners.offline), new PythonCoverage(this.runners.offline)]),
      ],
      findingSources: [
        new DotnetAnalyzerSource(this.runners.offline),
        new EslintSource(this.runners.offline, Object.keys(this.profiles.profile("typescript").devDependencies)),
        new RuffSource(this.runners.offline),
        new MypySource(this.runners.offline),
        new ProfileOverrideSource(),
        new SonarIssueSource(this.sonar, projectKey),
        new GitleaksSource(this.runners.offline),
        new NpmAuditSource(this.runners.online),
        new DotnetVulnerableSource(this.runners.online),
      ],
      release: async () => {
        if (!this.sonar.configured) return undefined;
        const deleted = await this.sonar.deleteProject(projectKey).catch(() => false);
        return deleted ? undefined : `Delete the SonarQube project ${projectKey} by hand; the token may not delete it.`;
      },
    };
  }
}
