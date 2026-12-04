import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import { Proof } from "../../../domain/classes/proof/Proof.js";
import type { ProofContent } from "../../../domain/interfaces/proof/ProofContent.js";
import type { IProofStore } from "../../../ports/interfaces/proof/IProofStore.js";
import { errorMessage } from "../../../shared/helpers/errors/errorMessage.js";
import { proofTarget } from "../../helpers/proof/proofTarget.js";
import type { ProofProposal } from "../../interfaces/proof/ProofProposal.js";
import type { RequestApproval } from "../approval/RequestApproval.js";

/**
 * Saves new and changed proofs as drafts and asks a person for one approval that covers them all (ADR 0015).
 * Every proof is checked before anything is saved; a draft that fails to save is reported and left out of the
 * approval, and the others go on.
 */
export class ProofProposer {
  constructor(private readonly proofs: IProofStore, private readonly requestApproval: RequestApproval) {}

  async propose(contents: readonly ProofContent[], origin: string): Promise<ProofProposal> {
    const ids = contents.map((c) => c.id);
    const twice = ids.find((id, i) => ids.indexOf(id) !== i);
    if (twice !== undefined) throw new DomainError(`Proof ${twice} is given twice.`);

    const proposal: ProofProposal = { created: [], changed: [], unchanged: [], drafts: [], failed: [] };
    const toSave: Proof[] = [];
    for (const content of contents) {
      const versions = await this.proofs.versions(content.id);
      if (versions.some((v) => v.state === "deprecated")) {
        throw new DomainError(`Proof ${content.id} is deprecated; give the new proof another id.`);
      }
      const approved = versions.find((v) => v.state === "approved");
      const waiting = versions.find((v) => v.state === "draft");
      const next = Math.max(0, ...versions.map((v) => v.version)) + 1;
      const candidate = Proof.draft(content, waiting?.version ?? next);
      if (approved?.digest === candidate.digest) proposal.unchanged.push(content.id);
      else if (waiting?.digest === candidate.digest) proposal.drafts.push(waiting);
      else {
        (approved ? proposal.changed : proposal.created).push(content.id);
        toSave.push(candidate);
      }
    }

    for (const draft of toSave) {
      try {
        await this.proofs.save(draft);
        proposal.drafts.push(draft);
      } catch (error) {
        proposal.failed.push({ id: draft.id, message: errorMessage(error) });
      }
    }
    if (proposal.drafts.length === 0) return proposal;
    const names = proposal.drafts.map((d) => d.id).sort((a, b) => a.localeCompare(b));
    proposal.approval = await this.requestApproval.execute("proof", proofTarget(proposal.drafts),
      `${origin}: approve ${String(names.length)} proof draft(s): ${names.join(", ")}; review each with aisdlc proof show <id>`);
    return proposal;
  }
}
