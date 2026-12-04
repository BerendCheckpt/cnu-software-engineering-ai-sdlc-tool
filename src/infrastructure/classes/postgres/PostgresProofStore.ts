import { TextNormalizer } from "../../../domain/classes/knowledge/TextNormalizer.js";
import { Proof } from "../../../domain/classes/proof/Proof.js";
import { proofText } from "../../../domain/helpers/proof/proofText.js";
import type { CorpusStatistics } from "../../../domain/interfaces/knowledge/CorpusStatistics.js";
import type { ProofKind } from "../../../domain/types/proof/ProofKind.js";
import type { ProofLanguage } from "../../../domain/types/proof/ProofLanguage.js";
import type { ProofState } from "../../../domain/types/proof/ProofState.js";
import type { IContentCodec } from "../../../ports/interfaces/encoding/IContentCodec.js";
import type { IProofStore } from "../../../ports/interfaces/proof/IProofStore.js";
import { tsqueryAnyOf } from "../../helpers/postgres/tsqueryAnyOf.js";
import type { Query } from "../../types/postgres/Query.js";
import type { Row } from "../../types/postgres/Row.js";
import type { PostgresDatabase } from "./PostgresDatabase.js";

/**
 * Proofs in PostgreSQL (ADR 0015). The body is stored only Brotli-encoded (`bytea`); its plain text is used once, on
 * write, for the search vector, built from normalized words like the prompts' so a lookup's terms match it.
 */
export class PostgresProofStore implements IProofStore {
  private counted: Promise<void> | undefined;

  constructor(
    private readonly db: PostgresDatabase,
    private readonly codec: IContentCodec,
    private readonly normalizer = new TextNormalizer(),
  ) {}

  async save(proof: Proof): Promise<void> {
    await this.write(this.db.query, proof);
  }

  async saveAll(proofs: readonly Proof[]): Promise<void> {
    await this.db.transaction(async (query) => {
      for (const proof of proofs) await this.write(query, proof);
    });
  }

  async versions(id: string): Promise<Proof[]> {
    const rows = await this.db.query("SELECT * FROM proofs WHERE id = $1 ORDER BY version", [id]);
    return rows.map((r) => this.toProof(r));
  }

  async list(): Promise<Proof[]> {
    const rows = await this.db.query("SELECT * FROM proofs WHERE state <> 'superseded' ORDER BY id, version");
    return rows.map((r) => this.toProof(r));
  }

  async search(terms: readonly string[], languages: readonly ProofLanguage[], limit: number): Promise<Proof[]> {
    const query = tsqueryAnyOf([...terms]);
    if (!query) return [];
    const rows = await this.db.query(
      `SELECT p.* FROM proofs p, to_tsquery('simple', $1) q
       WHERE p.state = 'approved' AND p.language = ANY($2) AND p.search @@ q
       ORDER BY ts_rank_cd(p.search, q) DESC, p.id LIMIT $3`, // the matcher ranks with bm25; this only bounds the pool
      [query, [...languages], limit]);
    return rows.map((r) => this.toProof(r));
  }

  async statistics(terms: readonly string[], languages: readonly ProofLanguage[]): Promise<CorpusStatistics> {
    this.counted ??= this.countMissingTerms().catch((error: unknown) => {
      this.counted = undefined; // tried again on the next lookup
      throw error;
    });
    await this.counted;
    const [corpus] = await this.db.query(
      `SELECT count(*)::int AS documents, coalesce(avg(term_count), 0)::float8 AS average
       FROM proofs WHERE state = 'approved' AND language = ANY($1)`, [[...languages]]);
    const queries = [...new Set(terms)].flatMap((term) => {
      const query = tsqueryAnyOf([term]);
      return query ? [{ term, query }] : [];
    });
    const rows = queries.length
      ? await this.db.query(
        `SELECT t.term, (SELECT count(*)::int FROM proofs p WHERE p.state = 'approved' AND p.language = ANY($3)
           AND p.search @@ to_tsquery('simple', t.query)) AS documents
         FROM unnest($1::text[], $2::text[]) AS t(term, query)`,
        [queries.map((q) => q.term), queries.map((q) => q.query), [...languages]])
      : [];
    return {
      documents: Number(corpus?.documents ?? 0),
      averageLength: Number(corpus?.average ?? 0),
      documentFrequency: new Map(rows.map((r) => [String(r.term), Number(r.documents)])),
    };
  }

  async always(languages: readonly ProofLanguage[]): Promise<Proof[]> {
    const rows = await this.db.query(
      "SELECT * FROM proofs WHERE state = 'approved' AND always AND language = ANY($1) ORDER BY id", [[...languages]]);
    return rows.map((r) => this.toProof(r));
  }

  /**
   * Proofs saved before `term_count` existed have none, and bm25 needs every length. Their bodies are only stored
   * encoded, so the counts are worked out here and written in one statement, once per process.
   */
  private async countMissingTerms(): Promise<void> {
    const rows = await this.db.query("SELECT * FROM proofs WHERE term_count IS NULL");
    if (!rows.length) return;
    const proofs = rows.map((r) => this.toProof(r));
    await this.db.query(
      `UPDATE proofs p SET term_count = t.count FROM unnest($1::text[], $2::int[], $3::int[]) AS t(id, version, count)
       WHERE p.id = t.id AND p.version = t.version AND p.term_count IS NULL`,
      [proofs.map((p) => p.id), proofs.map((p) => p.version), proofs.map((p) => this.normalizer.terms(proofText(p)).length)]);
  }

  private async write(query: Query, proof: Proof): Promise<void> {
    const p = proof.toProps();
    await query(
      `INSERT INTO proofs (id, version, kind, language, title, tags, always, body, digest, state, source_solution_id,
         created_at, decided_by, decided_at, reason, term_count, search)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
         setweight(to_tsvector('simple', $17), 'A') || setweight(to_tsvector('simple', $18), 'B')
           || setweight(to_tsvector('simple', $19), 'D'))
       ON CONFLICT (id, version) DO UPDATE SET kind = EXCLUDED.kind, language = EXCLUDED.language,
         title = EXCLUDED.title, tags = EXCLUDED.tags, always = EXCLUDED.always, body = EXCLUDED.body,
         digest = EXCLUDED.digest, state = EXCLUDED.state, source_solution_id = EXCLUDED.source_solution_id,
         created_at = EXCLUDED.created_at, decided_by = EXCLUDED.decided_by, decided_at = EXCLUDED.decided_at,
         reason = EXCLUDED.reason, term_count = EXCLUDED.term_count, search = EXCLUDED.search`,
      [p.id, p.version, p.kind, p.language, p.title, p.tags, p.always, Buffer.from(this.codec.encode(p.body)), p.digest,
        p.state, p.sourceSolutionId ?? null, p.createdAt, p.decidedBy ?? null, p.decidedAt ?? null, p.reason ?? null,
        this.normalizer.terms(proofText(p)).length, this.normalizer.normalize(p.title), this.normalizer.normalize(p.tags.join(" ")), this.normalizer.normalize(p.body)]);
  }

  private toProof(r: Row): Proof {
    const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);
    const sourceSolutionId = text(r.source_solution_id);
    const decidedBy = text(r.decided_by);
    const decidedAt = text(r.decided_at);
    const reason = text(r.reason);
    return Proof.restore({
      id: String(r.id),
      version: Number(r.version),
      kind: r.kind as ProofKind,
      language: r.language as ProofLanguage,
      title: String(r.title),
      tags: Array.isArray(r.tags) ? r.tags.map(String) : [],
      always: r.always === true,
      body: this.codec.decode(r.body as Uint8Array),
      digest: String(r.digest),
      state: r.state as ProofState,
      createdAt: String(r.created_at),
      ...(sourceSolutionId ? { sourceSolutionId } : {}),
      ...(decidedBy ? { decidedBy } : {}),
      ...(decidedAt ? { decidedAt } : {}),
      ...(reason ? { reason } : {}),
    });
  }
}
