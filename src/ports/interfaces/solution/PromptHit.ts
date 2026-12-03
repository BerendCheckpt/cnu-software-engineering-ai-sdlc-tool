export interface PromptHit {
  solutionId: string;
  /** Normalized text of the stored prompt. */
  normalizedPrompt: string;
  /** The database's own text rank. Informational only: the lookup ranks and decides with bm25 (ADR 0016). */
  relevance: number;
}
