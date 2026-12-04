import { mkdirSync } from "node:fs";
import path from "node:path";
import type { EvaluationResult } from "../../../domain/classes/evaluation/EvaluationResult.js";
import type { GateSnapshot } from "../../../domain/interfaces/cleanup/GateSnapshot.js";
import type { Snapshot } from "../../../domain/interfaces/cleanup/Snapshot.js";
import type { ICleanupGateFactory } from "../../../ports/interfaces/cleanup/ICleanupGateFactory.js";
import type { IDependencyRestorer } from "../../../ports/interfaces/cleanup/IDependencyRestorer.js";
import { isLinter } from "../../../ports/helpers/quality/isLinter.js";
import type { IProgress } from "../../../ports/interfaces/progress/IProgress.js";
import type { IProfileSource } from "../../../ports/interfaces/quality/IProfileSource.js";
import { AISDLC_DIR } from "../../../shared/constants/workspace/AISDLC_DIR.js";
import { errorMessage } from "../../../shared/helpers/errors/errorMessage.js";
import { runGates } from "../../helpers/evaluation/runGates.js";
import { installProfiles } from "../../helpers/quality/installProfiles.js";

/**
 * Restores packages, runs every gate in parallel, then collects findings: the linters with the aisdlc profiles and
 * SonarQube's, together (ADR 0014). No model involved.
 */
export class MeasureWorkspace {
  constructor(
    private readonly restorer: IDependencyRestorer,
    private readonly gates: ICleanupGateFactory,
    private readonly progress: IProgress,
    private readonly profiles: IProfileSource,
  ) {}

  async execute(runId: string, workspace: string): Promise<Snapshot> {
    mkdirSync(path.join(workspace, AISDLC_DIR), { recursive: true });
    this.progress.emit("restore packages", "started");
    await this.restorer.restore(workspace);
    this.progress.emit("restore packages", "done");
    // The linters always run with the aisdlc profiles (ADR 0014); .aisdlc is never committed.
    installProfiles(workspace, this.profiles);
    const gates = this.gates.forRun(runId);
    const { evaluators } = gates;
    const findingSources = gates.findingSources.filter((s) => !isLinter(s) || s.appliesTo(workspace));
    // Findings are read after the gates, because the SonarQube issues come from the scan the gates just ran.
    this.progress.emit("gates", "started", evaluators.map((e) => e.kind).join(", ") || "none");
    const results = await runGates(evaluators, workspace);
    for (const r of results) {
      this.progress.emit(`gate ${r.kind}`, r.isSkipped ? "info" : r.passed ? "done" : "failed", r.isSkipped ? "skipped" : r.digest);
    }
    this.progress.emit("findings", "started", findingSources.map((s) => s.name).join(", ") || "none");
    const findings = await Promise.all(findingSources.map(async (source) => {
      try {
        return await source.collect(workspace);
      } catch (error) {
        // A source that silently returned nothing would make every finding look fixed.
        throw new Error(`${source.name}: ${errorMessage(error)}`, { cause: error });
      }
    }));
    const limitations = findingSources.flatMap((s) => s.limitations?.() ?? []);
    this.progress.emit("findings", "done", `${String(findings.flat().length)} open`);
    return {
      gates: results.map(toGateSnapshot),
      findings: findings.flat(),
      ...(limitations.length ? { limitations } : {}),
      sources: findingSources.map((s) => s.name),
    };
  }
}

function toGateSnapshot(r: EvaluationResult): GateSnapshot {
  return {
    kind: r.kind,
    passed: r.passed,
    skipped: r.isSkipped,
    ...(r.metrics.tests ? { tests: r.metrics.tests } : {}),
    ...(r.metrics.coverage !== undefined ? { coverage: r.metrics.coverage } : {}),
  };
}
