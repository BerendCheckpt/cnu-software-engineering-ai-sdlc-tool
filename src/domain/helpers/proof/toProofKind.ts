import { DomainError } from "../../classes/errors/DomainError.js";
import { PROOF_KINDS } from "../../constants/proof/PROOF_KINDS.js";
import type { ProofKind } from "../../types/proof/ProofKind.js";

export function toProofKind(value: string): ProofKind {
  const kind = PROOF_KINDS.find((k) => k === value.trim().toLowerCase());
  if (!kind) throw new DomainError(`Not a proof kind: ${value}. Use ${PROOF_KINDS.join(", ")}.`);
  return kind;
}
