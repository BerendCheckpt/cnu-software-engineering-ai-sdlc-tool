import type { Approval } from "../../../domain/classes/approval/Approval.js";
import type { Proof } from "../../../domain/classes/proof/Proof.js";

/** What an import or crystallization asks a person to approve, and what it left alone. */
export interface ProofProposal {
  /** Drafts of ids that had no approved version. */
  created: string[];
  /** Drafts of ids whose approved version differs; that version stays in use until the draft is approved. */
  changed: string[];
  /** Ids whose approved version already has this content. */
  unchanged: string[];
  /** Every draft the approval covers, also ones that were already waiting with the same content. */
  drafts: Proof[];
  /** Drafts that could not be saved; the approval does not cover them. */
  failed: { id: string; message: string }[];
  approval?: Approval;
}
