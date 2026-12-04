import type { PlanParser } from "../../../domain/classes/plan/PlanParser.js";
import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import type { ProofLanguage } from "../../../domain/types/proof/ProofLanguage.js";
import type { IProofStore } from "../../../ports/interfaces/proof/IProofStore.js";
import type { PlanCheckReport } from "../../interfaces/plan/PlanCheckReport.js";
import type { StepCheck } from "../../interfaces/plan/StepCheck.js";
import { FindProofs } from "../proof/FindProofs.js";

/** How many near proofs a gap names, so the engineer can say which applies. */
const NEAREST = 2;

/**
 * Checks a plan against the approved proofs without a model (ADR 0015): each step gets the proof to copy or adapt,
 * or is a gap the engineer answers with one question; the language's mandatory checklists come with every plan.
 */
export class CheckPlan {
  constructor(private readonly parser: PlanParser, private readonly find: FindProofs, private readonly proofs: IProofStore) {}

  async execute(markdown: string, language?: ProofLanguage): Promise<PlanCheckReport> {
    const steps = this.parser.steps(markdown);
    if (!steps.length) throw new DomainError("The plan has no steps: write them as a numbered list.");
    const checks: StepCheck[] = [];
    for (const step of steps) {
      const ranked = await this.find.execute(step.text, language, false);
      const match = this.find.confident(ranked);
      checks.push(match ? { step, match, nearest: [] } : { step, nearest: ranked.slice(0, NEAREST) });
    }
    return { checklist: await this.proofs.always(FindProofs.languages(language)), steps: checks };
  }
}
