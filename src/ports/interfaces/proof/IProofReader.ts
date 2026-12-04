import type { ProofContent } from "../../../domain/interfaces/proof/ProofContent.js";

/** Reads the proof files in a folder that a developer maintains. */
export interface IProofReader {
  read(folder: string): ProofContent[];
}
