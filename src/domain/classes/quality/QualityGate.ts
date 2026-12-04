import { isRequired } from "../../helpers/cleanup/isRequired.js";
import type { Finding } from "../../interfaces/cleanup/Finding.js";
import type { GateVerdict } from "../../interfaces/quality/GateVerdict.js";
import type { StageReport } from "../../interfaces/quality/StageReport.js";
import type { CleanupLevel } from "../../types/cleanup/CleanupLevel.js";
import type { QualityPolicy } from "./QualityPolicy.js";

/**
 * Fail-closed (ADR 0014): the gate passes only when every stage ran, no finding blocks, and no tool reported
 * something it could not look at. A finding blocks when the policy says so and the engineer's level requires it:
 * BLOCKER and HIGH always, MEDIUM and LOW unless the engineer chose to leave them, INFO never.
 */
export class QualityGate {
  constructor(private readonly policy: QualityPolicy) {}

  /** Whether this one finding blocks at `level`; a later stage waits only for findings like this. */
  blocks(finding: Finding, level: CleanupLevel = "verbose"): boolean {
    return this.policy.blocking([finding]).length > 0 && isRequired(finding, level);
  }

  evaluate(reports: readonly StageReport[], limitations: readonly string[], level: CleanupLevel = "verbose"): GateVerdict {
    const notRun = reports.filter((r) => !r.ran).map((r) => r.stage);
    const blocking = reports.flatMap((r) => r.findings).filter((f) => this.blocks(f, level));
    return {
      passed: notRun.length === 0 && blocking.length === 0 && limitations.length === 0,
      blocking,
      notRun,
      limitations: [...limitations],
    };
  }
}
