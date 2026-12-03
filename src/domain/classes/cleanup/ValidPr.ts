import { findingLocation } from "../../../shared/helpers/findings/findingLocation.js";
import { findingKey } from "../../helpers/cleanup/findingKey.js";
import { isLinterSource } from "../../helpers/quality/isLinterSource.js";
import type { ComparisonOptions } from "../../interfaces/cleanup/ComparisonOptions.js";
import type { Finding } from "../../interfaces/cleanup/Finding.js";
import type { GateSnapshot } from "../../interfaces/cleanup/GateSnapshot.js";
import type { Snapshot } from "../../interfaces/cleanup/Snapshot.js";

/**
 * Decides whether the workspace is still at least as good as a reference measurement. An empty list means it is;
 * otherwise each entry says what got worse. This is what "a valid PR" means in code.
 */
export class ValidPr {
  private constructor(private readonly reference: Snapshot, private readonly current: Snapshot) {}

  static problems(reference: Snapshot, current: Snapshot, options: ComparisonOptions): string[] {
    const comparison = new ValidPr(reference, current);
    return [...comparison.gateProblems(options), ...comparison.sourceProblems(), ...comparison.newFindings()];
  }

  /** A finding source that ran for the reference must run now too, or its findings would look fixed. */
  private sourceProblems(): string[] {
    const now = new Set(this.current.sources ?? []);
    return (this.reference.sources ?? []).filter((s) => !now.has(s)).map((s) => `${s} ran before but did not run now`);
  }

  /**
   * Whether the reference measured findings of this source. A measurement from before the linters joined did not, so
   * the linters' findings are not "new" against it; they are judged from the next accepted measurement on.
   */
  private measuredBefore(source: string): boolean {
    const sources = this.reference.sources;
    return sources ? sources.includes(source) : !isLinterSource(source);
  }

  /** Findings that were open in the reference and are gone now. */
  static fixed(reference: Snapshot, current: Snapshot): Finding[] {
    return minus(reference.findings, current.findings);
  }

  private gateProblems(options: ComparisonOptions): string[] {
    const problems: string[] = [];
    for (const before of this.reference.gates.filter((g) => !g.skipped)) {
      const now = this.current.gates.find((g) => g.kind === before.kind);
      if (!now || now.skipped) {
        problems.push(`${before.kind} ran before but did not run now`);
        continue;
      }
      if (before.passed && !now.passed) problems.push(`${before.kind} passed before and fails now`);
      problems.push(...this.testProblems(before, now, options));
      if (before.coverage !== undefined && now.coverage !== undefined && now.coverage < before.coverage) {
        problems.push(`${before.kind} coverage went down from ${String(before.coverage)}% to ${String(now.coverage)}%`);
      }
    }
    return problems;
  }

  private testProblems(before: GateSnapshot, now: GateSnapshot, options: ComparisonOptions): string[] {
    if (!before.tests || !now.tests) return [];
    const problems: string[] = [];
    const knownFailures = new Set(before.tests.failing);
    const newFailures = now.tests.failing.filter((t) => !knownFailures.has(t));
    if (newFailures.length) problems.push(`${before.kind}: newly failing ${newFailures.slice(0, 5).join(", ")}`);
    if (now.tests.total < before.tests.total && !options.fewerTestsApproved) {
      problems.push(`${before.kind}: ${String(before.tests.total - now.tests.total)} fewer tests than before`);
    }
    return problems;
  }

  private newFindings(): string[] {
    const added = minus(this.current.findings, this.reference.findings).filter((f) => this.measuredBefore(f.source));
    return added.slice(0, 5).map((f) => `new ${f.source} finding ${f.rule} in ${findingLocation(f)}`)
      .concat(added.length > 5 ? [`and ${String(added.length - 5)} more new findings`] : []);
  }
}

/** The findings of `from` that `remove` does not have, counting duplicates: two equal findings need two to cancel. */
function minus(from: Finding[], remove: Finding[]): Finding[] {
  const remaining = countByKey(remove);
  return from.filter((f) => {
    const left = remaining.get(findingKey(f)) ?? 0;
    if (left > 0) {
      remaining.set(findingKey(f), left - 1);
      return false;
    }
    return true;
  });
}

function countByKey(findings: Finding[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const f of findings) counts.set(findingKey(f), (counts.get(findingKey(f)) ?? 0) + 1);
  return counts;
}
