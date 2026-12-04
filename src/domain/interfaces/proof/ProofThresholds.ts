export interface ProofThresholds {
  /** The best proof must hold at least this share of a step's terms. */
  minimumCoverage: number;
  /** ...and rank this much above the next one, or the step is a gap: no model guesses between two proofs. */
  minimumLead: number;
}
