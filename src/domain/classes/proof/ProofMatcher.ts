import { proofText } from "../../helpers/proof/proofText.js";
import { termCoverage } from "../../helpers/knowledge/termCoverage.js";
import type { CorpusStatistics } from "../../interfaces/knowledge/CorpusStatistics.js";
import type { ProofThresholds } from "../../interfaces/proof/ProofThresholds.js";
import type { RankedProof } from "../../interfaces/proof/RankedProof.js";
import { Bm25 } from "../knowledge/Bm25.js";
import type { TextNormalizer } from "../knowledge/TextNormalizer.js";
import type { Proof } from "./Proof.js";

/**
 * Ranks approved proofs for a piece of a plan without a model (ADR 0015): bm25 over the approved proofs, as the
 * solution lookup ranks prompts, and the share of the query's terms each proof holds. A match must be both clearly
 * about the step and clearly ahead of the next proof; anything else is a gap the engineer answers.
 */
export class ProofMatcher {
  constructor(private readonly normalizer: TextNormalizer, private readonly thresholds: ProofThresholds) {}

  rank(query: string, candidates: readonly Proof[], corpus: CorpusStatistics): RankedProof[] {
    const terms = this.normalizer.terms(query);
    if (!terms.length) return [];
    const bm25 = new Bm25(corpus);
    return candidates
      .map((proof) => {
        const documentTerms = this.normalizer.terms(proofText(proof));
        return { proof, relevance: bm25.score(terms, documentTerms), coverage: termCoverage(terms, documentTerms) };
      })
      .filter((r) => r.relevance > 0)
      .sort((a, b) => b.relevance - a.relevance || a.proof.id.localeCompare(b.proof.id));
  }

  /** The ranked proofs that are about the query: enough of its terms, whatever their lead. */
  relevant(ranked: readonly RankedProof[]): RankedProof[] {
    return ranked.filter((r) => r.coverage >= this.thresholds.minimumCoverage);
  }

  /** The proof to use, or none when the best one is not about the query or not clearly ahead of the next. */
  confident(ranked: readonly RankedProof[]): RankedProof | undefined {
    const [top, runnerUp] = ranked;
    if (!top || top.coverage < this.thresholds.minimumCoverage) return undefined;
    if (runnerUp && top.relevance < runnerUp.relevance * (1 + this.thresholds.minimumLead)) return undefined;
    return top;
  }
}
