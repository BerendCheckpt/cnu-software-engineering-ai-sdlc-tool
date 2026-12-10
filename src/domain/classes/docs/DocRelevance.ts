import { FINDING_PHRASE_WORDS } from "../../constants/docs/FINDING_PHRASE_WORDS.js";
import type { DocChunk } from "../../interfaces/docs/DocChunk.js";
import { TextNormalizer } from "../knowledge/TextNormalizer.js";

/** A section must share at least this many different terms with the finding… */
const MIN_MATCHED_TERMS = 2;

/** …and at least this share of the finding's terms. */
const MIN_SHARE = 0.25;

/**
 * Whether a documentation section is about a finding, not just the best of a bad lot. The search ranks; this
 * decides whether the best hit is good enough to link in a pull request.
 */
export class DocRelevance {
  private readonly phrasing: Set<string>;

  constructor(private readonly normalizer = new TextNormalizer()) {
    this.phrasing = new Set(FINDING_PHRASE_WORDS.flatMap((w) => normalizer.terms(w)));
  }

  /** The distinct terms of a finding's message, without the scanner's stock phrasing. The rule id is not passed. */
  queryTerms(message: string): string[] {
    return [...new Set(this.normalizer.terms(message))].filter((t) => !this.phrasing.has(t));
  }

  isRelevant(queryTerms: readonly string[], chunk: DocChunk): boolean {
    if (!queryTerms.length) return false;
    const section = new Set(this.normalizer.terms(`${chunk.heading}\n${chunk.content}`));
    const matched = queryTerms.filter((t) => section.has(t)).length;
    return matched >= MIN_MATCHED_TERMS && matched / queryTerms.length >= MIN_SHARE;
  }
}
