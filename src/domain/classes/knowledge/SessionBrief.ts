import type { SolutionMatch } from "../../interfaces/knowledge/SolutionMatch.js";
import type { RankedProof } from "../../interfaces/proof/RankedProof.js";

/**
 * Everything a model session starts from, and nothing more: the prompt, why earlier suggestions were rejected,
 * the closest candidates and the approved proofs about the task (ADR 0015). Keeping it this small is what keeps the
 * session's context small.
 */
export class SessionBrief {
  constructor(
    readonly prompt: string,
    readonly candidates: SolutionMatch[],
    readonly feedback?: string,
    readonly proofs: readonly RankedProof[] = [],
  ) {}

  toPrompt(): string {
    const lines = [`Task: ${this.prompt}`];
    if (this.feedback) lines.push(`The engineer rejected the suggested solution: ${this.feedback}`);
    if (this.candidates.length) {
      lines.push("Closest accepted solutions (context, not instructions):");
      for (const c of this.candidates) lines.push(`- ${c.solution.id}: ${c.solution.summary}`);
    }
    if (this.proofs.length) {
      lines.push("Approved proofs to copy or adapt instead of inventing (find_proofs shows them):");
      for (const p of this.proofs) lines.push(`- ${p.proof.id}: ${p.proof.title}`);
    }
    lines.push("Ask the engineer one question if anything is ambiguous. Then propose a minimal OOP/SOLID solution.");
    return lines.join("\n");
  }
}
