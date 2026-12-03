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
- **+** Front-door decisions no longer depend on any database's ranking; see the ranking decision below.
- The `node:sqlite` reader stays only inside `SqliteKnowledgeCopier`, and goes once every engineer has migrated.

## Ranking for the front door
`LookupSolutions` suggests without the model only when the best match overlaps the prompt by 0.6 (Dice) and leads
the runner-up by 20% on relevance. Under FTS5 the relevance and the order were bm25, which weighs a term by how rare
it is among the indexed prompts and normalizes for length. PostgreSQL's `ts_rank_cd` does neither.

Measured on 400 near-paraphrases of 15 stored prompts (`test/lookupBenchmark.test.ts`), feeding `ts_rank_cd` into
the same rule changed 22 decisions (5.5%) compared with FTS5: 6 prompts FTS5 answered went to the model, and 16
prompts FTS5 rightly handed to the model got a suggestion, typically when the prompt carried a rare word that
belongs to another solution ("add unit test loop sonar" suggested the fix-loop test, not the Sonar retry).

**Decision (engineer, 2026-12-03, replacing the earlier choice for `ts_rank_cd`):** the database only finds
candidates (up to 100, by prefix match on the GIN index); the domain class `Bm25` ranks them and supplies the
relevance, with FTS5's formula (k1 1.2, b 0.75, prefix matching, IDF floored at 1e-6) over corpus statistics from
the store (`ISolutionStore.promptStatistics`: prompt count, mean length, document frequency per query term). The
decision rule and its thresholds are unchanged. On the same 400 paraphrases it decides exactly as FTS5 did, and the
test keeps it that way. Each lookup adds two small queries (statistics), and loads only the top three solutions.
