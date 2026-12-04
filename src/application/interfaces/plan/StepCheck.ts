import type { PlanStep } from "../../../domain/interfaces/plan/PlanStep.js";
import type { RankedProof } from "../../../domain/interfaces/proof/RankedProof.js";

/** One step of a plan: the proof to use, or a gap with the nearest proofs for the engineer to judge. */
export interface StepCheck {
  step: PlanStep;
  match?: RankedProof;
  nearest: RankedProof[];
}
