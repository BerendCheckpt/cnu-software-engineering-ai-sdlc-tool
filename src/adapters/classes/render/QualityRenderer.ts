import type { QualityResult } from "../../../application/interfaces/quality/QualityResult.js";
import { normalizeSeverity } from "../../../domain/helpers/quality/normalizeSeverity.js";
import type { Finding } from "../../../domain/interfaces/cleanup/Finding.js";
import { findingLocation } from "../../../shared/helpers/findings/findingLocation.js";

const MAX_PER_FILE = 10;
const MAX_FINDINGS = 60;

/** The quality gate as text, bounded so a small model's context stays small: at most 60 findings, 10 per file. */
export class QualityRenderer {
  result(r: QualityResult): string {
    const { verdict } = r;
    const lines = [
      `Quality gate: ${verdict.passed ? "PASSED" : "FAILED"} for ${r.repository}`,
      ...r.reports.map((s) => s.ran
        ? `  ${s.stage}: ran, ${String(s.findings.length)} finding${s.findings.length === 1 ? "" : "s"}`
        : `  ${s.stage}: not run, an earlier stage is not clean`),
      ...verdict.limitations.map((l) => `  not seen: ${l}`),
    ];
    if (verdict.blocking.length) lines.push("", ...this.findings(verdict.blocking));
    if (verdict.notRun.length) lines.push("", `Fix the findings above, then run the check again: ${verdict.notRun.join(", ")} still has to run.`);
    if (r.releaseNote) lines.push("", r.releaseNote);
    return lines.join("\n");
  }

  private findings(blocking: Finding[]): string[] {
    const byFile = new Map<string, Finding[]>();
    for (const f of blocking) byFile.set(f.file, [...(byFile.get(f.file) ?? []), f]);
    const lines: string[] = [];
    let shown = 0;
    let counted = 0;
    for (const [file, list] of byFile) {
      if (shown === MAX_FINDINGS) break;
      const visible = list.slice(0, Math.min(MAX_PER_FILE, MAX_FINDINGS - shown));
      for (const f of visible) {
        lines.push(`${normalizeSeverity(f.severity)} ${f.source} ${findingLocation(f) || "(project)"} [${f.rule}] ${f.message}`);
      }
      shown += visible.length;
      counted += list.length;
      if (list.length > visible.length) lines.push(`  and ${String(list.length - visible.length)} more in ${file || "the project"}`);
    }
    // Only files that got no line at all are left; their findings are not counted above.
    if (blocking.length > counted) lines.push(`${String(blocking.length - counted)} more blocking findings in other files.`);
    return lines;
  }
}
