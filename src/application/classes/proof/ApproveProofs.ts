import type { Approval } from "../../../domain/classes/approval/Approval.js";
import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import type { Proof } from "../../../domain/classes/proof/Proof.js";
import type { IApprovalStore } from "../../../ports/interfaces/approval/IApprovalStore.js";
import type { IProofStore } from "../../../ports/interfaces/proof/IProofStore.js";
import { proofTarget } from "../../helpers/proof/proofTarget.js";

const ENTRY = /^([a-z0-9-]{1,64}):v(\d{1,6})$/;

/**
 * Carries out an approved proof approval once: exactly the drafts it names, with the content that was reviewed.
 * Each draft becomes the approved version of its id and the version it replaces is superseded, all in one go.
 */
export class ApproveProofs {
  constructor(private readonly approvals: IApprovalStore, private readonly proofs: IProofStore) {}

  async execute(approval: Approval): Promise<Proof[]> {
    approval.ensureApprovedFor("proof");
    const decidedBy = approval.toProps().decidedBy ?? "";
    const entries = approval.target.slice(0, approval.target.lastIndexOf("@")).split(",");
    const drafts: Proof[] = [];
    const superseded: Proof[] = [];
    for (const entry of entries) {
      const match = ENTRY.exec(entry);
      if (!match) throw new DomainError(`Approval ${approval.id} does not name proof drafts.`);
      const [, id = "", version = ""] = match;
      const versions = await this.proofs.versions(id);
      const draft = versions.find((v) => v.version === Number(version));
      if (draft?.state !== "draft") {
        throw new DomainError(`Proof ${id} v${version} is ${draft?.state ?? "missing"}, not a draft waiting for approval.`);
      }
      drafts.push(draft);
      superseded.push(...versions.filter((v) => v.state === "approved"));
    }
    if (proofTarget(drafts) !== approval.target) {
      throw new DomainError("The proof drafts changed after they were reviewed; import them again for a new approval.");
    }
    for (const old of superseded) old.supersede();
    for (const draft of drafts) draft.approve(decidedBy);
    await this.proofs.saveAll([...superseded, ...drafts]);
    approval.consume("proof");
    await this.approvals.save(approval);
    return drafts;
  }
}
