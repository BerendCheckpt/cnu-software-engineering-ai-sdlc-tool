import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import type { IKnowledgeCopier } from "../../../ports/interfaces/database/IKnowledgeCopier.js";
import type { TableCopy } from "../../../ports/interfaces/database/TableCopy.js";
import type { Row } from "../../types/postgres/Row.js";
import type { PostgresDatabase } from "./PostgresDatabase.js";

/** How one table of the SQLite knowledge file maps onto PostgreSQL. */
interface TableSpec {
  table: string;
  select: string;
  insert: string;
  params: (row: Row) => unknown[];
}

const MAX_ERRORS_PER_TABLE = 5;

/** A nullable TEXT column: node:sqlite returns a string or null. */
const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** Parents before children, so every foreign key finds its row. Generated ids and search columns are rebuilt. */
const TABLES: TableSpec[] = [
  {
    table: "solutions",
    select: "SELECT * FROM solutions ORDER BY created_at",
    insert: "INSERT INTO solutions (id, prompt, summary, diff, state, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
    params: (r) => [r.id, r.prompt, r.summary, r.diff, r.state, r.created_at],
  },
  {
    table: "prompts",
    select: "SELECT * FROM prompts ORDER BY id",
    insert: "INSERT INTO prompts (solution_id, hash, normalized) VALUES ($1, $2, $3)",
    params: (r) => [r.solution_id, r.hash, r.normalized],
  },
  {
    table: "evaluations",
    select: "SELECT * FROM evaluations ORDER BY rowid",
    insert: `INSERT INTO evaluations (solution_id, kind, passed, digest, report_path, created_at)
             VALUES ($1, $2, $3, $4, $5, $6)`,
    params: (r) => [r.solution_id, r.kind, r.passed === 1, r.digest, text(r.report_path), r.created_at],
  },
  {
    table: "applications",
    select: "SELECT * FROM applications ORDER BY rowid",
    insert: `INSERT INTO applications (solution_id, repository, commit_sha, files, pull_request_url)
             VALUES ($1, $2, $3, $4::jsonb, $5)`,
    params: (r) => [r.solution_id, r.repository, r.commit_sha, r.files, text(r.pull_request_url)],
  },
  {
    table: "feedback",
    select: "SELECT * FROM feedback ORDER BY rowid",
    insert: "INSERT INTO feedback (solution_id, reason, created_at) VALUES ($1, $2, $3)",
    params: (r) => [r.solution_id, r.reason, r.created_at],
  },
  {
    table: "plan_items",
    select: "SELECT * FROM plan_items",
    insert: "INSERT INTO plan_items (plan, solution_id) VALUES ($1, $2)",
    params: (r) => [r.plan, r.solution_id],
  },
  {
    table: "approvals",
    select: "SELECT * FROM approvals ORDER BY requested_at",
    insert: `INSERT INTO approvals (id, kind, target, reason, status, requested_at, decided_by, decided_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    params: (r) => [r.id, r.kind, r.target, r.reason, r.status, r.requested_at, text(r.decided_by), text(r.decided_at)],
  },
  {
    table: "doc_sources",
    select: "SELECT * FROM doc_sources",
    insert: "INSERT INTO doc_sources (id, framework, version, url, fetched_at) VALUES ($1, $2, $3, $4, $5)",
    params: (r) => [r.id, r.framework, r.version, r.url, r.fetched_at],
  },
  {
    table: "doc_chunks",
    select: "SELECT * FROM doc_chunks ORDER BY rowid",
    insert: `INSERT INTO doc_chunks (source_id, framework, version, heading, content, url)
             VALUES ($1, $2, $3, $4, $5, $6)`,
    params: (r) => [r.source_id, r.framework, r.version, r.heading, r.content, r.url],
  },
  {
    table: "cleanup_runs",
    select: "SELECT * FROM cleanup_runs",
    insert: "INSERT INTO cleanup_runs (id, state, data) VALUES ($1, $2, $3::jsonb)",
    params: (r) => [r.id, r.state, r.data],
  },
  {
    table: "cleanup_batches",
    select: "SELECT * FROM cleanup_batches ORDER BY run_id, number",
    insert: "INSERT INTO cleanup_batches (run_id, number, status, data) VALUES ($1, $2, $3, $4::jsonb)",
    params: (r) => [r.run_id, r.number, r.status, r.data],
  },
  {
    table: "fix_loops",
    select: "SELECT * FROM fix_loops",
    insert: "INSERT INTO fix_loops (subject, state, data) VALUES ($1, $2, $3::jsonb)",
    params: (r) => [r.subject, r.state, r.data],
  },
  {
    table: "linked_repositories",
    select: "SELECT * FROM linked_repositories",
    insert: "INSERT INTO linked_repositories (name, path, linked_at) VALUES ($1, $2, $3)",
    params: (r) => [r.name, r.path, r.linked_at],
  },
];

/**
 * Copies `knowledge.db` (the SQLite store before ADR 0016) into PostgreSQL. The file is opened read-only and never
 * changed. Each row is its own statement: a row that fails is counted and reported, and the copy goes on.
 */
export class SqliteKnowledgeCopier implements IKnowledgeCopier {
  constructor(private readonly file: string, private readonly target: PostgresDatabase) {}

  async copy(): Promise<TableCopy[]> {
    if (!existsSync(this.file)) throw new DomainError(`There is no SQLite knowledge file at ${this.file}.`);
    await this.requireEmptyTarget();
    const source = new DatabaseSync(this.file, { readOnly: true });
    try {
      const report: TableCopy[] = [];
      for (const spec of TABLES) report.push(await this.copyTable(source, spec));
      return report;
    } finally {
      source.close();
    }
  }

  private async requireEmptyTarget(): Promise<void> {
    const [row] = await this.target.query(
      `SELECT (SELECT count(*) FROM solutions) + (SELECT count(*) FROM approvals) + (SELECT count(*) FROM doc_sources)
            + (SELECT count(*) FROM cleanup_runs) + (SELECT count(*) FROM fix_loops)
            + (SELECT count(*) FROM linked_repositories) AS total`);
    if (Number(row?.total ?? 0) > 0) {
      throw new DomainError("The PostgreSQL knowledge store already has data. The copy only runs into an empty " +
        "store, so nothing is copied twice.");
    }
  }

  private async copyTable(source: DatabaseSync, spec: TableSpec): Promise<TableCopy> {
    const result: TableCopy = { table: spec.table, copied: 0, failed: 0, errors: [] };
    const exists = source.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(spec.table);
    if (!exists) return result;
    for (const row of source.prepare(spec.select).all() as Row[]) {
      try {
        await this.target.query(spec.insert, spec.params(row));
        result.copied++;
      } catch (error) {
        result.failed++;
        if (result.errors.length < MAX_ERRORS_PER_TABLE) result.errors.push(String(error));
      }
    }
    return result;
  }
}
