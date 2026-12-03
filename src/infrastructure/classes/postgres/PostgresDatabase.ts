import pg from "pg";
import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import { SCHEMA } from "../../constants/postgres/SCHEMA.js";
import type { Query } from "../../types/postgres/Query.js";
import type { Row } from "../../types/postgres/Row.js";

/** Any constant works: it only keeps two processes from creating the schema at the same time. */
const SCHEMA_LOCK = 4_242_001;

const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * The connection pool to the knowledge store (ADR 0016). The schema is created once, on the first statement, so
 * building the app stays synchronous and a command that never touches the store never connects.
 *
 * `namespace` puts every table in its own PostgreSQL schema instead of `public`; tests use it to stay isolated.
 */
export class PostgresDatabase {
  private readonly pool: pg.Pool | undefined;
  private schema: Promise<void> | undefined;

  constructor(connectionString: string | undefined, private readonly namespace?: string) {
    if (namespace !== undefined && !IDENTIFIER.test(namespace)) throw new Error(`Not a schema name: ${namespace}`);
    this.pool = connectionString
      ? new pg.Pool({
        connectionString,
        max: 5,
        allowExitOnIdle: true,
        ...(namespace ? { options: `-c search_path=${namespace}` } : {}),
      })
      : undefined;
  }

  readonly query: Query = async (sql, params = []) => {
    const pool = await this.ready();
    return (await pool.query<Row>(sql, [...params])).rows;
  };

  /** Runs `work` in one transaction: committed when it resolves, rolled back when it throws. */
  async transaction<T>(work: (query: Query) => Promise<T>): Promise<T> {
    const client = await (await this.ready()).connect();
    try {
      await client.query("BEGIN");
      const result = await work(async (sql, params = []) => (await client.query<Row>(sql, [...params])).rows);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool?.end();
  }

  private async ready(): Promise<pg.Pool> {
    const pool = this.pool;
    if (!pool) {
      throw new DomainError("AISDLC_DATABASE_URL is not set. Run `aisdlc db up` once: it starts the PostgreSQL " +
        "container and writes the connection URL to .env.");
    }
    this.schema ??= this.createSchema(pool);
    await this.schema;
    return pool;
  }

  private async createSchema(pool: pg.Pool): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query("SELECT pg_advisory_lock($1)", [SCHEMA_LOCK]);
      if (this.namespace) await client.query(`CREATE SCHEMA IF NOT EXISTS ${this.namespace}`);
      await client.query(SCHEMA);
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [SCHEMA_LOCK]);
      client.release();
    }
  }
}
