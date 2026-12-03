import { CleanupBatch } from "../../../domain/classes/cleanup/CleanupBatch.js";
import { CleanupRun } from "../../../domain/classes/cleanup/CleanupRun.js";
import type { BatchProps } from "../../../domain/interfaces/cleanup/BatchProps.js";
import type { RunProps } from "../../../domain/interfaces/cleanup/RunProps.js";
import type { ICleanupStore } from "../../../ports/interfaces/cleanup/ICleanupStore.js";
import type { PostgresDatabase } from "./PostgresDatabase.js";

/** Runs and batches as jsonb documents; the state columns are only there to read them at a glance. */
export class PostgresCleanupStore implements ICleanupStore {
  constructor(private readonly db: PostgresDatabase) {}

  async saveRun(run: CleanupRun): Promise<void> {
    await this.db.query(
      `INSERT INTO cleanup_runs (id, state, data) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, data = EXCLUDED.data`,
      [run.id, run.state, JSON.stringify(run.toProps())]);
  }

  async run(id: string): Promise<CleanupRun | undefined> {
    const [row] = await this.db.query("SELECT data FROM cleanup_runs WHERE id = $1", [id]);
    return row ? CleanupRun.restore(row.data as RunProps) : undefined;
  }

  async runOnBranch(repository: string, branch: string): Promise<CleanupRun | undefined> {
    const rows = await this.db.query("SELECT data FROM cleanup_runs");
    return rows.map((r) => CleanupRun.restore(r.data as RunProps))
      .find((run) => run.repository === repository && run.branch === branch);
  }

  async saveBatch(batch: CleanupBatch): Promise<void> {
    await this.db.query(
      `INSERT INTO cleanup_batches (run_id, number, status, data) VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (run_id, number) DO UPDATE SET status = EXCLUDED.status, data = EXCLUDED.data`,
      [batch.runId, batch.number, batch.status, JSON.stringify(batch.toProps())]);
  }

  async batches(runId: string): Promise<CleanupBatch[]> {
    const rows = await this.db.query("SELECT data FROM cleanup_batches WHERE run_id = $1 ORDER BY number", [runId]);
    return rows.map((r) => CleanupBatch.restore(r.data as BatchProps));
  }
}
