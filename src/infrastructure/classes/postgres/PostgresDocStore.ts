import type { DocChunk } from "../../../domain/interfaces/docs/DocChunk.js";
import type { DocScope } from "../../../domain/interfaces/docs/DocScope.js";
import type { DocSource } from "../../../domain/interfaces/docs/DocSource.js";
import type { IDocStore } from "../../../ports/interfaces/docs/IDocStore.js";
import type { IndexedDocSource } from "../../../ports/interfaces/docs/IndexedDocSource.js";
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

  /**
   * A scope without versions matches its framework at any version; one with versions matches the pairs
   * `framework/version` (neither may hold a `/`, see `YamlSourceCatalog`).
   */
  async search(terms: string[], limit: number, scopes?: readonly DocScope[]): Promise<DocChunk[]> {
    const query = tsqueryAnyOf(terms);
    if (!query || scopes?.length === 0) return [];
    const anyVersion = (scopes ?? []).filter((s) => !s.versions).map((s) => s.framework);
    const pairs = (scopes ?? []).flatMap((s) => (s.versions ?? []).map((v) => `${s.framework}/${v}`));
    const rows = await this.db.query(
      `SELECT source_id, heading, content, url FROM doc_chunks, to_tsquery('simple', $1) q
       WHERE search @@ q
         AND (NOT $2::boolean OR framework = ANY($3::text[]) OR framework || '/' || version = ANY($4::text[]))
       ORDER BY ts_rank_cd($5::float4[], search, q) DESC, id LIMIT $6`,
      [query, scopes !== undefined, anyVersion, pairs, RANK_WEIGHTS, limit]);
    return rows.map((r) => this.toChunk(r));
  }

  async chunksOf(sourceId: string): Promise<DocChunk[]> {
    const rows = await this.db.query(
      "SELECT source_id, heading, content, url FROM doc_chunks WHERE source_id = $1 ORDER BY id", [sourceId]);
    return rows.map((r) => this.toChunk(r));
  }

  async sources(): Promise<IndexedDocSource[]> {
    const rows = await this.db.query("SELECT id, framework, version, url, fetched_at FROM doc_sources ORDER BY id");
    return rows.map((r) => ({
      id: String(r.id), framework: String(r.framework), version: String(r.version), url: String(r.url),
      fetchedAt: String(r.fetched_at),
    }));
  }

  async removeSource(sourceId: string): Promise<void> {
    await this.db.transaction(async (query) => {
      await query("DELETE FROM doc_chunks WHERE source_id = $1", [sourceId]);
      await query("DELETE FROM doc_sources WHERE id = $1", [sourceId]);
    });
  }

  private toChunk(r: Row): DocChunk {
    return { sourceId: String(r.source_id), heading: String(r.heading), content: String(r.content), url: String(r.url) };
  }
}
