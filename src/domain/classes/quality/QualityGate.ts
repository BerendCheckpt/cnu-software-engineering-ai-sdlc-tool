import type { GateVerdict } from "../../interfaces/quality/GateVerdict.js";
import type { StageReport } from "../../interfaces/quality/StageReport.js";
import type { QualityPolicy } from "./QualityPolicy.js";

/**
 * Zero tolerance, fail-closed (ADR 0014): the gate passes only when every stage ran, no finding blocks under the
 * policy (everything but INFO), and no tool reported something it could not look at.
 */
export class QualityGate {
  constructor(private readonly policy: QualityPolicy) {}

  evaluate(reports: readonly StageReport[], limitations: readonly string[]): GateVerdict {
    const notRun = reports.filter((r) => !r.ran).map((r) => r.stage);
    const blocking = this.policy.blocking(reports.flatMap((r) => r.findings));
    return {
      passed: notRun.length === 0 && blocking.length === 0 && limitations.length === 0,
      blocking,
      notRun,
      limitations: [...limitations],
    };
  }
}
