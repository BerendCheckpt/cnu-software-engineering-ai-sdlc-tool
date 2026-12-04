import type { Proof } from "../../../domain/classes/proof/Proof.js";
import type { CorpusStatistics } from "../../../domain/interfaces/knowledge/CorpusStatistics.js";
import type { ProofLanguage } from "../../../domain/types/proof/ProofLanguage.js";

/** Every version of every proof (ADR 0015). */
export interface IProofStore {
  save(proof: Proof): Promise<void>;
  /** All or nothing, in the order given: one person's decision is never half applied. */
  saveAll(proofs: readonly Proof[]): Promise<void>;
  /** Every version of one id, oldest first. */
  versions(id: string): Promise<Proof[]>;
  /** Every version that is in use, waiting or deprecated (not superseded), by id then version. */
  list(): Promise<Proof[]>;
  /** Approved proofs in these languages that have any of the terms (by prefix); only bounds the pool to rank. */
  search(terms: readonly string[], languages: readonly ProofLanguage[], limit: number): Promise<Proof[]>;
  /** bm25's statistics over the approved proofs in these languages. */
  statistics(terms: readonly string[], languages: readonly ProofLanguage[]): Promise<CorpusStatistics>;
  /** The approved mandatory checklists for these languages. */
  always(languages: readonly ProofLanguage[]): Promise<Proof[]>;
}
