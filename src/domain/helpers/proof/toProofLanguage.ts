import { DomainError } from "../../classes/errors/DomainError.js";
import { PROOF_LANGUAGES } from "../../constants/proof/PROOF_LANGUAGES.js";
import type { ProofLanguage } from "../../types/proof/ProofLanguage.js";

/** Case-insensitive, like every identifier matched against config. */
export function toProofLanguage(value: string): ProofLanguage {
  const language = PROOF_LANGUAGES.find((l) => l === value.trim().toLowerCase());
  if (!language) throw new DomainError(`Not a proof language: ${value}. Use ${PROOF_LANGUAGES.join(", ")}.`);
  return language;
}
