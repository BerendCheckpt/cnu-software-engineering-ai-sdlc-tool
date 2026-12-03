import { EvaluationResult } from "../../../domain/classes/evaluation/EvaluationResult.js";
import { TextNormalizer } from "../../../domain/classes/knowledge/TextNormalizer.js";
import { Solution } from "../../../domain/classes/solution/Solution.js";
import type { Application } from "../../../domain/interfaces/knowledge/Application.js";
import type { CorpusStatistics } from "../../../domain/interfaces/knowledge/CorpusStatistics.js";
import type { Feedback } from "../../../domain/interfaces/knowledge/Feedback.js";
import type { EvaluationKind } from "../../../domain/types/evaluation/EvaluationKind.js";
import type { SolutionState } from "../../../domain/types/solution/SolutionState.js";
import type { ISolutionStore } from "../../../ports/interfaces/solution/ISolutionStore.js";
import type { PromptHit } from "../../../ports/interfaces/solution/PromptHit.js";
import { tsqueryAnyOf } from "../../helpers/postgres/tsqueryAnyOf.js";
import type { Row } from "../../types/postgres/Row.js";
import type { PostgresDatabase } from "./PostgresDatabase.js";

export class PostgresSolutionStore implements ISolutionStore {
  constructor(
    private readonly db: PostgresDatabase,
    private readonly normalizer = new TextNormalizer(),
  ) {}

  async save(solution: Solution): Promise<void> {
    const p = solution.toProps();
    await this.db.query(
      `INSERT INTO solutions (id, prompt, summary, diff, state, created_at) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET summary = EXCLUDED.summary, diff = EXCLUDED.diff, state = EXCLUDED.state`,
      [p.id, p.prompt, p.summary, p.diff, p.state, p.createdAt]);
  }

  async get(id: string): Promise<Solution | undefined> {
    const [row] = await this.db.query("SELECT * FROM solutions WHERE id = $1", [id]);
    return row ? this.toSolution(row) : undefined;
  }

  async indexPrompt(solutionId: string, prompt: string): Promise<void> {
    await this.db.query(
      `INSERT INTO prompts (solution_id, hash, normalized) VALUES ($1, $2, $3)
       ON CONFLICT (solution_id, hash) DO NOTHING`,
      [solutionId, this.normalizer.hash(prompt), this.normalizer.normalize(prompt)]);
  }

  async findByPromptHash(hash: string): Promise<string[]> {
    const rows = await this.db.query("SELECT DISTINCT solution_id FROM prompts WHERE hash = $1", [hash]);
    return rows.map((r) => String(r.solution_id));
  }

  async searchPrompts(terms: string[], limit: number): Promise<PromptHit[]> {
    const query = tsqueryAnyOf(terms);
    if (!query) return [];
    const rows = await this.db.query(
      `SELECT p.solution_id, p.normalized, ts_rank_cd(p.search, q) AS score
       FROM prompts p, to_tsquery('simple', $1) q
       WHERE p.search @@ q ORDER BY score DESC, p.id LIMIT $2`, // the lookup ranks with bm25; this only bounds the pool
      [query, limit]);
    return rows.map((r) => ({
      solutionId: String(r.solution_id),
      normalizedPrompt: String(r.normalized),
      relevance: Number(r.score),
    }));
  }

  async promptStatistics(terms: string[]): Promise<CorpusStatistics> {
    const [corpus] = await this.db.query(
      `SELECT count(*)::int AS documents,
              coalesce(avg(cardinality(string_to_array(normalized, ' '))), 0)::float8 AS average
       FROM prompts`);
    const queries = [...new Set(terms)].flatMap((term) => {
      const query = tsqueryAnyOf([term]);
      return query ? [{ term, query }] : [];
    });
    const rows = queries.length
      ? await this.db.query(
        `SELECT t.term, (SELECT count(*)::int FROM prompts p WHERE p.search @@ to_tsquery('simple', t.query)) AS documents
         FROM unnest($1::text[], $2::text[]) AS t(term, query)`,
        [queries.map((q) => q.term), queries.map((q) => q.query)])
      : [];
    return {
      documents: Number(corpus?.documents ?? 0),
      averageLength: Number(corpus?.average ?? 0),
      documentFrequency: new Map(rows.map((r) => [String(r.term), Number(r.documents)])),
    };
  }

  async saveEvaluation(solutionId: string, result: EvaluationResult): Promise<void> {
    await this.db.query(
      `INSERT INTO evaluations (solution_id, kind, passed, digest, report_path, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [solutionId, result.kind, result.passed, result.digest, result.reportPath ?? null, new Date().toISOString()]);
  }

  async evaluations(solutionId: string): Promise<EvaluationResult[]> {
    const rows = await this.db.query(
      "SELECT * FROM evaluations WHERE solution_id = $1 ORDER BY created_at, id", [solutionId]);
    return rows.map((r) => new EvaluationResult(
      r.kind as EvaluationKind, r.passed === true, String(r.digest), optional(r.report_path)));
  }

  async saveApplication(a: Application): Promise<void> {
    await this.db.query(
      `INSERT INTO applications (solution_id, repository, commit_sha, files, pull_request_url)
       VALUES ($1, $2, $3, $4::jsonb, $5)`,
      [a.solutionId, a.repository, a.commit, JSON.stringify(a.files), a.pullRequestUrl ?? null]);
  }

  async applications(solutionId: string): Promise<Application[]> {
    const rows = await this.db.query("SELECT * FROM applications WHERE solution_id = $1 ORDER BY id", [solutionId]);
    return rows.map((r) => {
      const pullRequestUrl = optional(r.pull_request_url);
      return {
        solutionId: String(r.solution_id),
        repository: String(r.repository),
        commit: String(r.commit_sha),
        files: r.files as string[],
        ...(pullRequestUrl ? { pullRequestUrl } : {}),
      };
    });
  }

  async saveFeedback(f: Feedback): Promise<void> {
    await this.db.query("INSERT INTO feedback (solution_id, reason, created_at) VALUES ($1, $2, $3)",
      [f.solutionId, f.reason, f.createdAt]);
  }

  async addToPlan(plan: string, solutionId: string): Promise<void> {
    await this.db.query("INSERT INTO plan_items (plan, solution_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [plan, solutionId]);
  }

  async plan(plan: string): Promise<Solution[]> {
    const rows = await this.db.query(
      "SELECT s.* FROM plan_items i JOIN solutions s ON s.id = i.solution_id WHERE i.plan = $1 ORDER BY s.created_at",
      [plan]);
    return rows.map((r) => this.toSolution(r));
  }

  private toSolution(r: Row): Solution {
    return Solution.restore({
      id: String(r.id),
      prompt: String(r.prompt),
      summary: String(r.summary),
      diff: String(r.diff),
      state: r.state as SolutionState,
      createdAt: String(r.created_at),
    });
  }
}

/** A nullable text column: the string, or undefined for NULL and the empty string. */
function optional(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}
