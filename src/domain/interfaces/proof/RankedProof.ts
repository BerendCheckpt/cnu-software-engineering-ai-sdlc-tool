import type { Proof } from "../../classes/proof/Proof.js";

export interface RankedProof {
  proof: Proof;
  /** bm25 over the approved proofs, as the solution lookup ranks prompts. */
  relevance: number;
  /** The share of the query's terms the proof has (0..1). */
  coverage: number;
}
