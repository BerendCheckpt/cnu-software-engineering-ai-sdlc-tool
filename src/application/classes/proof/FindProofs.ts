import type { ProofMatcher } from "../../../domain/classes/proof/ProofMatcher.js";
import type { TextNormalizer } from "../../../domain/classes/knowledge/TextNormalizer.js";
import { PROOF_LANGUAGES } from "../../../domain/constants/proof/PROOF_LANGUAGES.js";
import type { RankedProof } from "../../../domain/interfaces/proof/RankedProof.js";
import type { ProofLanguage } from "../../../domain/types/proof/ProofLanguage.js";
import type { IProofStore } from "../../../ports/interfaces/proof/IProofStore.js";

/** How many proofs the full-text search may hand over; enough that a good match is never cut off by its order. */
const CANDIDATE_POOL = 100;

/** Finds approved proofs for a task or a plan step without a model: full-text candidates, ranked with bm25. */
export class FindProofs {
  constructor(
    private readonly proofs: IProofStore,
    private readonly matcher: ProofMatcher,
    private readonly normalizer: TextNormalizer,
  ) {}

  /** The languages a proof for `language` may be in: that one and `any`; every language when none is given. */
  static languages(language?: ProofLanguage): ProofLanguage[] {
    return language && language !== "any" ? [language, "any"] : [...PROOF_LANGUAGES];
  }

  /** Ranked proofs; the mandatory checklists are left out when `withChecklists` is false. */
  async execute(text: string, language?: ProofLanguage, withChecklists = true): Promise<RankedProof[]> {
    const terms = this.normalizer.terms(text);
    if (!terms.length) return [];
    const languages = FindProofs.languages(language);
    const candidates = (await this.proofs.search(terms, languages, CANDIDATE_POOL)).filter((p) => withChecklists || !p.always);
    if (!candidates.length) return [];
    return this.matcher.rank(text, candidates, await this.proofs.statistics(terms, languages));
  }

  /** At most `limit` proofs that are about the text, for a model session's brief. */
  async relevant(text: string, limit: number, language?: ProofLanguage): Promise<RankedProof[]> {
    return this.matcher.relevant(await this.execute(text, language)).slice(0, limit);
  }

  confident(ranked: readonly RankedProof[]): RankedProof | undefined {
    return this.matcher.confident(ranked);
  }
}
