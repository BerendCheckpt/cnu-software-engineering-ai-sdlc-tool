# ADR 0016: PostgreSQL 19 as the knowledge store

- **Status:** Accepted
- **Date:** 2026-12-03
- **Supersedes:** [ADR 0003](0003-sqlite-fts5-knowledge-store.md)

## Context
The knowledge store is about to grow: good-practice proofs (ADR 0015) are searched by every coding task, and the
store should become shareable between engineers later. The engineer decided on PostgreSQL (latest) on 2026-12-03.
PostgreSQL covers everything FTS5 gave us: ranked full-text search (`tsvector`, `tsquery` with prefix `:*`,
`ts_rank_cd`, GIN indexes), plus concurrent writers, `jsonb` and a server several sessions can share.

## Decision
- **PostgreSQL 19** (Debian 13 image `postgres:19-trixie`, pinned by digest) through the `pg` driver.
  `aisdlc db up` runs it in a container named `aisdlc-postgres`, on `127.0.0.1:5440` (not 5432/5433, where an
  installed PostgreSQL usually listens; `--port` picks another the first time), with the volume `aisdlc-pgdata`.
  The first time it makes a random password and, once the server is up, writes `AISDLC_DATABASE_URL` to the
  git-ignored `.env`; the password reaches the container through the environment by name, never on a command line.
  A container that `docker run` created but could not start is removed again.
- **Same ports, now async.** The six `I*Store` ports keep their methods and return promises. Each has one
  `Postgres*Store` in `src/infrastructure/classes/postgres/`. No SQL exists outside those classes.
- **Schema** (`SCHEMA.ts`) is idempotent and created on first use, under an advisory lock.
  - Search columns are generated `tsvector`s with the `simple` configuration: prompts are already normalized and
    stemmed by `TextNormalizer`, and doc chunks were unstemmed under FTS5 as well. Doc headings weigh five times
    content, as `bm25(…, 5.0, 1.0)` did.
  - JSON documents are `jsonb`; booleans are `boolean`; timestamps stay ISO-8601 `text` so the domain's strings
    round-trip unchanged.
  - `COLLATE NOCASE` on linked repository names becomes a unique index on `lower(name)`.
- **Migration.** `aisdlc db migrate-from-sqlite` copies `knowledge/knowledge.db` into an empty store, opened
  read-only, one statement per row: a failed row is counted and reported, and the copy continues. It refuses a store
  that already has data, so nothing is copied twice. The SQLite file is never changed.
- **Tests** start one throw-away PostgreSQL 19 container per run (`test/postgres.setup.ts`, using the same
  `DockerPostgresServer`), and every test gets its own schema.

## Consequences
- **+** One search model for prompts, docs and proofs; concurrent writers; ready to share as a server.
- **+** The domain and application layers did not change, apart from awaiting the stores.
- **−** Docker must run for aisdlc and for `npm test`. It already had to for the gates (ADR 0008).
- **−** Ranking differs from FTS5's bm25: `ts_rank_cd` has no inverse document frequency. `LookupSolutions` uses
  the rank for its "top leads the runner-up by 20%" rule, so the front door can answer less often. See the ranking
  decision below.
- The `node:sqlite` reader stays only inside `SqliteKnowledgeCopier`, and goes once every engineer has migrated.

## Ranking for the front door
`LookupSolutions` suggests without the model only when the best match leads the runner-up by 20% on `relevance`.
Under FTS5 that was bm25, which weighs rare terms higher (inverse document frequency) and normalizes for length;
`ts_rank_cd` does neither, so near-equal prompts score closer together and the front door may hand more prompts to
the model. Every existing lookup, front-door and gateway test passes unchanged.

**Decision (engineer, 2026-12-03):** keep PostgreSQL's `ts_rank_cd`; no bm25 emulation. If benchmarks later show
too few zero-token answers, the alternatives considered were: `ts_rank` with length normalization, bm25 computed in
SQL from `ts_stat`, or a lead rule on the Dice overlap.
