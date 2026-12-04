import type { ProofKind } from "../../../domain/types/proof/ProofKind.js";
import type { ProofLanguage } from "../../../domain/types/proof/ProofLanguage.js";

/** What a person says about a proof crystallized from a solution; the body is the solution's change. */
export interface ProofDetails {
  id: string;
  title: string;
  language: ProofLanguage;
  kind: ProofKind;
  tags: string[];
}
