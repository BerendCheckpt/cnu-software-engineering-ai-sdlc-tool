import type { Proof } from "../../../domain/classes/proof/Proof.js";
import type { StepCheck } from "./StepCheck.js";

export interface PlanCheckReport {
  /** The approved mandatory checklists for the plan's language, whether a step matches them or not. */
  checklist: Proof[];
  steps: StepCheck[];
}
