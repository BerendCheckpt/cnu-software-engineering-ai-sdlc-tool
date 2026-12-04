import type { ProofThresholds } from "../../interfaces/proof/ProofThresholds.js";

/** The same 20% lead the solution lookup asks for (DEFAULT_THRESHOLDS); half of a step's terms must be in the proof. */
export const PROOF_THRESHOLDS: ProofThresholds = { minimumCoverage: 0.5, minimumLead: 0.2 };
