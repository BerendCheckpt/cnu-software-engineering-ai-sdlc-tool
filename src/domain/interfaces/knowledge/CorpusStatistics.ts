/** What bm25 needs to know about all indexed prompts: how many, how long, and how many contain each term. */
export interface CorpusStatistics {
  /** The number of indexed prompts. */
  documents: number;
  /** The mean number of terms in an indexed prompt. */
  averageLength: number;
  /** Per query term: how many indexed prompts have a term that starts with it (prefix match, as the search). */
  documentFrequency: ReadonlyMap<string, number>;
}
