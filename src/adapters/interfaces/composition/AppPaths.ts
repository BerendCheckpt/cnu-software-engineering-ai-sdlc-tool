export interface AppPaths {
  home: string;
  /** The SQLite knowledge file from before PostgreSQL (ADR 0016); only `db migrate-from-sqlite` reads it. */
  database: string;
  docs: string;
  mirrors: string;
  work: string;
  sources: string;
  migrations: string;
  migrationSkills: string;
  cleanupPolicy: string;
  noise: string;
  quality: string;
  /** The linter profiles developers manage: config/quality/profiles/<language>/ (ADR 0014). */
  profiles: string;
  /** The proof files developers maintain, imported with a person's approval (ADR 0015). */
  proofs: string;
  runners: string;
  /** The interactive session's command history. */
  history: string;
  /** One `<session>.jsonl` of step events per session, for listeners such as `aisdlc watch`. */
  sessions: string;
}
