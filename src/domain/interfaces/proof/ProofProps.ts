import type { ProofState } from "../../types/proof/ProofState.js";
import type { ProofContent } from "./ProofContent.js";

export interface ProofProps extends ProofContent {
  version: number;
  /** sha256 of the content, so an approval names exactly what was reviewed. */
  digest: string;
  state: ProofState;
  createdAt: string;
  decidedBy?: string;
  decidedAt?: string;
  /** Why the proof was deprecated. */
  reason?: string;
}
