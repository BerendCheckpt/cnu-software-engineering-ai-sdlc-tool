import type { EvaluationResult } from "../../../domain/classes/evaluation/EvaluationResult.js";
import type { Solution } from "../../../domain/classes/solution/Solution.js";
import type { Application } from "../../../domain/interfaces/knowledge/Application.js";
import type { CorpusStatistics } from "../../../domain/interfaces/knowledge/CorpusStatistics.js";
import type { Feedback } from "../../../domain/interfaces/knowledge/Feedback.js";
import type { PromptHit } from "./PromptHit.js";

export interface ISolutionStore {
  save(solution: Solution): Promise<void>;
  get(id: string): Promise<Solution | undefined>;
  /** Indexes a prompt as resolved by a solution, for exact and full-text lookup. */
  indexPrompt(solutionId: string, prompt: string): Promise<void>;
  findByPromptHash(hash: string): Promise<string[]>;
  /** Candidates that share at least one term (prefix match); their order carries no meaning. */
  searchPrompts(terms: string[], limit: number): Promise<PromptHit[]>;
  /** Corpus statistics over all indexed prompts, for bm25 scoring of these query terms. */
  promptStatistics(terms: string[]): Promise<CorpusStatistics>;
  saveEvaluation(solutionId: string, result: EvaluationResult): Promise<void>;
  evaluations(solutionId: string): Promise<EvaluationResult[]>;
  saveApplication(application: Application): Promise<void>;
  applications(solutionId: string): Promise<Application[]>;
  saveFeedback(feedback: Feedback): Promise<void>;
  addToPlan(plan: string, solutionId: string): Promise<void>;
  plan(plan: string): Promise<Solution[]>;
}
