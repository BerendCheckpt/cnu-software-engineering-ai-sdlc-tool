import type { ProofKind } from "../../types/proof/ProofKind.js";
import type { ProofLanguage } from "../../types/proof/ProofLanguage.js";

/** What a person reviews and approves: everything about a proof except its life cycle. */
export interface ProofContent {
  /** Stable across versions, for example `repository-pattern`. */
  id: string;
  kind: ProofKind;
  language: ProofLanguage;
  title: string;
  tags: string[];
  /** A mandatory checklist: shown for every plan in its language, not only when it matches. */
  always: boolean;
  body: string;
  /** The accepted solution it was crystallized from, if any. */
  sourceSolutionId?: string;
}
