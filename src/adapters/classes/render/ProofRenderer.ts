import type { PlanCheckReport } from "../../../application/interfaces/plan/PlanCheckReport.js";
import type { Proof } from "../../../domain/classes/proof/Proof.js";
import type { RankedProof } from "../../../domain/interfaces/proof/RankedProof.js";

/** A proof body is shown up to this many lines; a model asks for no more than it can use (ADR 0006). */
const MAX_LINES = 60;

/** At most this many proof bodies in one answer; further proofs are named only. */
const MAX_BODIES = 5;

/** Proofs and plan checks as bounded text for the terminal and for a model's tool result. */
export class ProofRenderer {
  found(ranked: readonly RankedProof[]): string {
    if (!ranked.length) return "No approved proof fits. Ask the engineer one question instead of inventing.";
    const shown = ranked.slice(0, MAX_BODIES);
    return shown.map((r) => this.proof(r.proof, `relevance ${r.relevance.toFixed(2)}, covers ${this.percent(r.coverage)}`))
      .join("\n\n");
  }

  check(report: PlanCheckReport): string {
    const lines: string[] = [];
    const bodies = new Set<string>();
    const show = (proof: Proof) => {
      if (bodies.has(proof.id) || bodies.size >= MAX_BODIES) return;
      bodies.add(proof.id);
      lines.push("", this.proof(proof));
    };
    if (report.checklist.length) {
      lines.push("Mandatory checklists (follow every one):");
      for (const proof of report.checklist) lines.push(`- ${proof.id}: ${proof.title}`);
    }
    const gaps = report.steps.filter((s) => !s.match).length;
    lines.push("", `Steps: ${String(report.steps.length - gaps)} with a proof, ${String(gaps)} gap(s).`);
    for (const { step, match, nearest } of report.steps) {
      if (match) {
        lines.push(`${String(step.number)}. ${step.text}\n   use proof ${match.proof.id} v${String(match.proof.version)} ` +
          `(covers ${this.percent(match.coverage)}): copy or adapt it.`);
      } else {
        const near = nearest.length ? ` Nearest, not certain: ${nearest.map((n) => n.proof.id).join(", ")}.` : "";
        lines.push(`${String(step.number)}. ${step.text}\n   GAP: no proof fits. Ask the engineer one question; do not explore or invent.${near}`);
      }
    }
    for (const proof of report.checklist) show(proof);
    for (const { match } of report.steps) if (match) show(match.proof);
    const named = new Set([...report.checklist.map((p) => p.id), ...report.steps.flatMap((s) => (s.match ? [s.match.proof.id] : []))]);
    if (named.size > bodies.size) lines.push("", "More proofs are named above than shown; read each with find_proofs or aisdlc proof show <id>.");
    return lines.join("\n").trim();
  }

  private proof(proof: Proof, note?: string): string {
    const lines = proof.body.split("\n");
    const body = lines.length > MAX_LINES
      ? [...lines.slice(0, MAX_LINES), `… ${String(lines.length - MAX_LINES)} more lines: aisdlc proof show ${proof.id}`]
      : lines;
    const header = `## ${proof.id} v${String(proof.version)} (${proof.kind}, ${proof.language}): ${proof.title}` +
      (note ? ` [${note}]` : "");
    return [header, ...body].join("\n");
  }

  private percent(share: number): string {
    return `${String(Math.round(share * 100))}%`;
  }
}
