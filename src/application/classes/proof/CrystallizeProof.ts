import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import type { ISolutionStore } from "../../../ports/interfaces/solution/ISolutionStore.js";
import { requireSolution } from "../../helpers/solution/requireSolution.js";
import type { ProofDetails } from "../../interfaces/proof/ProofDetails.js";
import type { ProofProposal } from "../../interfaces/proof/ProofProposal.js";
import type { ProofProposer } from "./ProofProposer.js";

/** Turns the change of an accepted, evaluated solution into a proof draft that a person approves. */
export class CrystallizeProof {
  constructor(private readonly solutions: ISolutionStore, private readonly proposer: ProofProposer) {}

  async execute(solutionId: string, details: ProofDetails): Promise<ProofProposal> {
    const solution = await requireSolution(this.solutions, solutionId);
    if (!solution.isSuggestable) {
      throw new DomainError(`Solution ${solutionId} is ${solution.state}; only an accepted one can become a proof.`);
    }
    if (!solution.diff.trim()) throw new DomainError(`Solution ${solutionId} has no change to keep as a proof.`);
    return this.proposer.propose([{ ...details, always: false, body: solution.diff, sourceSolutionId: solutionId }],
      `crystallize solution ${solutionId}`);
  }
}
