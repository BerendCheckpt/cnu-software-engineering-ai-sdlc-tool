import type { IProofReader } from "../../../ports/interfaces/proof/IProofReader.js";
import type { ProofProposal } from "../../interfaces/proof/ProofProposal.js";
import type { ProofProposer } from "./ProofProposer.js";

/** Reads a folder of proof files and asks one approval for every new or changed proof in it. */
export class ImportProofs {
  constructor(private readonly reader: IProofReader, private readonly proposer: ProofProposer) {}

  async execute(folder: string): Promise<ProofProposal> {
    return this.proposer.propose(this.reader.read(folder), `import ${folder}`);
  }
}
