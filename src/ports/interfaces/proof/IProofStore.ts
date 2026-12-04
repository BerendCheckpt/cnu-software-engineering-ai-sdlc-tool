import type { Proof } from "../../../domain/classes/proof/Proof.js";

/** Every version of every proof (ADR 0015). */
export interface IProofStore {
  save(proof: Proof): Promise<void>;
  /** All or nothing, in the order given: one person's decision is never half applied. */
  saveAll(proofs: readonly Proof[]): Promise<void>;
  /** Every version of one id, oldest first. */
  versions(id: string): Promise<Proof[]>;
  /** Every version that is in use, waiting or deprecated (not superseded), by id then version. */
  list(): Promise<Proof[]>;
}
