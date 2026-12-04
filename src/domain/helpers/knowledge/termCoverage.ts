/**
 * The share of the query's distinct terms that the document has, matched by prefix like the full-text search. A plan
 * step is short and a proof long, so this, not a symmetric overlap, says whether the proof is about the step.
 */
export function termCoverage(queryTerms: readonly string[], documentTerms: readonly string[]): number {
  const query = [...new Set(queryTerms)];
  if (!query.length) return 0;
  const found = query.filter((term) => documentTerms.some((t) => t.startsWith(term))).length;
  return found / query.length;
}
