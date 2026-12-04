/**
 * The knowledge store on PostgreSQL (ADR 0016). Every statement is idempotent, so it runs on each start.
 *
 * - Search columns are generated `tsvector`s with GIN indexes, built with the `simple` configuration: prompts are
 *   already normalized and stemmed by `TextNormalizer`, and doc chunks were searched unstemmed under FTS5 too.
 * - Timestamps stay ISO-8601 `text`, exactly as the domain writes them, so they come back unchanged.
 * - JSON documents (clean-up runs and batches, fix loops, applied files) are `jsonb`.
 */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS solutions (
  id text PRIMARY KEY, prompt text NOT NULL, summary text NOT NULL, diff text NOT NULL,
  state text NOT NULL, created_at text NOT NULL);
CREATE TABLE IF NOT EXISTS prompts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, solution_id text NOT NULL REFERENCES solutions(id),
  hash text NOT NULL, normalized text NOT NULL,
  search tsvector GENERATED ALWAYS AS (to_tsvector('simple', normalized)) STORED,
  UNIQUE (solution_id, hash));
CREATE INDEX IF NOT EXISTS prompts_hash ON prompts (hash);
CREATE INDEX IF NOT EXISTS prompts_search ON prompts USING gin (search);
CREATE TABLE IF NOT EXISTS evaluations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, solution_id text NOT NULL REFERENCES solutions(id),
  kind text NOT NULL, passed boolean NOT NULL, digest text NOT NULL, report_path text, created_at text NOT NULL);
CREATE TABLE IF NOT EXISTS applications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, solution_id text NOT NULL REFERENCES solutions(id),
  repository text NOT NULL, commit_sha text NOT NULL, files jsonb NOT NULL, pull_request_url text);
CREATE TABLE IF NOT EXISTS feedback (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, solution_id text NOT NULL REFERENCES solutions(id),
  reason text NOT NULL, created_at text NOT NULL);
CREATE TABLE IF NOT EXISTS plan_items (
  plan text NOT NULL, solution_id text NOT NULL REFERENCES solutions(id), PRIMARY KEY (plan, solution_id));
CREATE TABLE IF NOT EXISTS approvals (
  id text PRIMARY KEY, kind text NOT NULL, target text NOT NULL, reason text NOT NULL, status text NOT NULL,
  requested_at text NOT NULL, decided_by text, decided_at text);
CREATE TABLE IF NOT EXISTS doc_sources (
  id text PRIMARY KEY, framework text NOT NULL, version text NOT NULL, url text NOT NULL, fetched_at text NOT NULL);
CREATE TABLE IF NOT EXISTS doc_chunks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, source_id text NOT NULL, framework text NOT NULL,
  version text NOT NULL, heading text NOT NULL, content text NOT NULL, url text NOT NULL,
  search tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', heading), 'A') || setweight(to_tsvector('simple', content), 'D')) STORED);
CREATE INDEX IF NOT EXISTS doc_chunks_source ON doc_chunks (source_id);
CREATE INDEX IF NOT EXISTS doc_chunks_search ON doc_chunks USING gin (search);
CREATE TABLE IF NOT EXISTS cleanup_runs (id text PRIMARY KEY, state text NOT NULL, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS cleanup_batches (
  run_id text NOT NULL REFERENCES cleanup_runs(id), number integer NOT NULL, status text NOT NULL,
  data jsonb NOT NULL, PRIMARY KEY (run_id, number));
CREATE TABLE IF NOT EXISTS fix_loops (subject text PRIMARY KEY, state text NOT NULL, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS linked_repositories (name text NOT NULL, path text NOT NULL, linked_at text NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS linked_repositories_name ON linked_repositories (lower(name));
CREATE TABLE IF NOT EXISTS proofs (
  id text NOT NULL, version integer NOT NULL, kind text NOT NULL, language text NOT NULL, title text NOT NULL,
  tags text[] NOT NULL, always boolean NOT NULL, body bytea NOT NULL, digest text NOT NULL, state text NOT NULL,
  source_solution_id text REFERENCES solutions(id), created_at text NOT NULL, decided_by text, decided_at text,
  reason text, search tsvector NOT NULL, PRIMARY KEY (id, version));
ALTER TABLE proofs ADD COLUMN IF NOT EXISTS term_count integer;
CREATE UNIQUE INDEX IF NOT EXISTS proofs_one_approved ON proofs (id) WHERE state = 'approved';
CREATE UNIQUE INDEX IF NOT EXISTS proofs_one_draft ON proofs (id) WHERE state = 'draft';
CREATE INDEX IF NOT EXISTS proofs_search ON proofs USING gin (search);
`;
