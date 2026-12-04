import { TextNormalizer } from "../../../domain/classes/knowledge/TextNormalizer.js";
import { Proof } from "../../../domain/classes/proof/Proof.js";
import type { ProofKind } from "../../../domain/types/proof/ProofKind.js";
import type { ProofLanguage } from "../../../domain/types/proof/ProofLanguage.js";
import type { ProofState } from "../../../domain/types/proof/ProofState.js";
import type { IContentCodec } from "../../../ports/interfaces/encoding/IContentCodec.js";
import type { IProofStore } from "../../../ports/interfaces/proof/IProofStore.js";
import type { Query } from "../../types/postgres/Query.js";
import type { Row } from "../../types/postgres/Row.js";
import type { PostgresDatabase } from "./PostgresDatabase.js";

/**
 * Proofs in PostgreSQL (ADR 0015). The body is stored only Brotli-encoded (`bytea`); its plain text is used once, on
 * write, for the search vector, built from normalized words like the prompts' so a lookup's terms match it.
 */
export class PostgresProofStore implements IProofStore {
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

  private async write(query: Query, proof: Proof): Promise<void> {
    const p = proof.toProps();
    await query(
      `INSERT INTO proofs (id, version, kind, language, title, tags, always, body, digest, state, source_solution_id,
         created_at, decided_by, decided_at, reason, search)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
         setweight(to_tsvector('simple', $16), 'A') || setweight(to_tsvector('simple', $17), 'B')
           || setweight(to_tsvector('simple', $18), 'D'))
       ON CONFLICT (id, version) DO UPDATE SET kind = EXCLUDED.kind, language = EXCLUDED.language,
         title = EXCLUDED.title, tags = EXCLUDED.tags, always = EXCLUDED.always, body = EXCLUDED.body,
         digest = EXCLUDED.digest, state = EXCLUDED.state, source_solution_id = EXCLUDED.source_solution_id,
         created_at = EXCLUDED.created_at, decided_by = EXCLUDED.decided_by, decided_at = EXCLUDED.decided_at,
         reason = EXCLUDED.reason, search = EXCLUDED.search`,
      [p.id, p.version, p.kind, p.language, p.title, p.tags, p.always, Buffer.from(this.codec.encode(p.body)), p.digest,
        p.state, p.sourceSolutionId ?? null, p.createdAt, p.decidedBy ?? null, p.decidedAt ?? null, p.reason ?? null,
        this.normalizer.normalize(p.title), this.normalizer.normalize(p.tags.join(" ")), this.normalizer.normalize(p.body)]);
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
