import type { DocChunk } from "../../../domain/interfaces/docs/DocChunk.js";
import type { DocSource } from "../../../domain/interfaces/docs/DocSource.js";
import type { IDocStore } from "../../../ports/interfaces/docs/IDocStore.js";
import { tsqueryAnyOf } from "../../helpers/postgres/tsqueryAnyOf.js";
import type { Row } from "../../types/postgres/Row.js";
import type { PostgresDatabase } from "./PostgresDatabase.js";

/** Rank weights for {D, C, B, A}: a heading (A) counts five times as much as content (D), as under FTS5. */
const RANK_WEIGHTS = "{0.2,0.2,0.2,1.0}";

export class PostgresDocStore implements IDocStore {
  constructor(private readonly db: PostgresDatabase) {}

  async replaceChunks(source: DocSource, chunks: DocChunk[], fetchedAt = new Date().toISOString()): Promise<void> {
    await this.db.transaction(async (query) => {
      await query("DELETE FROM doc_chunks WHERE source_id = $1", [source.id]);
      for (const c of chunks) {
        await query(
          "INSERT INTO doc_chunks (source_id, framework, version, heading, content, url) VALUES ($1, $2, $3, $4, $5, $6)",
          [source.id, source.framework, source.version, c.heading, c.content, c.url]);
      }
      await query(
        `INSERT INTO doc_sources (id, framework, version, url, fetched_at) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET fetched_at = EXCLUDED.fetched_at`,
        [source.id, source.framework, source.version, source.url, fetchedAt]);
    });
  }

  async hasSource(sourceId: string): Promise<boolean> {
    return (await this.db.query("SELECT 1 FROM doc_sources WHERE id = $1", [sourceId])).length > 0;
  }

  async search(terms: string[], limit: number, framework?: string, version?: string): Promise<DocChunk[]> {
    const query = tsqueryAnyOf(terms);
    if (!query) return [];
    const rows = await this.db.query(
      `SELECT source_id, heading, content, url FROM doc_chunks, to_tsquery('simple', $1) q
       WHERE search @@ q AND ($2::text IS NULL OR framework = $2) AND ($3::text IS NULL OR version = $3)
       ORDER BY ts_rank_cd($4::float4[], search, q) DESC, id LIMIT $5`,
      [query, framework ?? null, version ?? null, RANK_WEIGHTS, limit]);
    return rows.map((r) => this.toChunk(r));
  }

  async chunksOf(sourceId: string): Promise<DocChunk[]> {
    const rows = await this.db.query(
      "SELECT source_id, heading, content, url FROM doc_chunks WHERE source_id = $1 ORDER BY id", [sourceId]);
    return rows.map((r) => this.toChunk(r));
  }

  private toChunk(r: Row): DocChunk {
    return { sourceId: String(r.source_id), heading: String(r.heading), content: String(r.content), url: String(r.url) };
  }
}
