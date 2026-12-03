import type { CorpusStatistics } from "../../interfaces/knowledge/CorpusStatistics.js";

/** Term saturation and length normalization, the values FTS5's bm25() uses. */
const K1 = 1.2;
const B = 0.75;

/** FTS5 never lets a term count negatively, even one that is in most prompts. */
const MINIMUM_IDF = 1e-6;

/**
 * Okapi bm25, computed the way SQLite FTS5 did before ADR 0016, so the front door decides as it did then: a term
 * that is rare among the indexed prompts counts much more than a common one, and shorter prompts score higher.
 * Query terms match prompt terms by prefix, like the full-text search that finds the candidates.
 * It needs nothing but the corpus statistics, so the decision no longer depends on how a database ranks.
 */
export class Bm25 {
  constructor(private readonly corpus: CorpusStatistics) {}

  score(queryTerms: readonly string[], promptTerms: readonly string[]): number {
    const length = promptTerms.length;
    const average = this.corpus.averageLength || 1;
    let score = 0;
    for (const term of new Set(queryTerms)) {
      const frequency = promptTerms.filter((t) => t.startsWith(term)).length;
      if (frequency === 0) continue;
      score += this.idf(term) * (frequency * (K1 + 1)) / (frequency + K1 * (1 - B + B * length / average));
    }
    return score;
  }

  private idf(term: string): number {
    const documents = this.corpus.documents;
    const containing = this.corpus.documentFrequency.get(term) ?? 0;
    return Math.max(Math.log((documents - containing + 0.5) / (containing + 0.5)), MINIMUM_IDF);
  }
}
