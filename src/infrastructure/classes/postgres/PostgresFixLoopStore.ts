import { FixLoop } from "../../../domain/classes/quality/FixLoop.js";
import type { FixLoopProps } from "../../../domain/interfaces/quality/FixLoopProps.js";
import type { IFixLoopStore } from "../../../ports/interfaces/quality/IFixLoopStore.js";
import type { PostgresDatabase } from "./PostgresDatabase.js";

/** One row per task; its attempts are kept as jsonb, like the clean-up batches. */
export class PostgresFixLoopStore implements IFixLoopStore {
  constructor(private readonly db: PostgresDatabase) {}

  async save(loop: FixLoop): Promise<void> {
    const props = loop.toProps();
    await this.db.query(
      `INSERT INTO fix_loops (subject, state, data) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (subject) DO UPDATE SET state = EXCLUDED.state, data = EXCLUDED.data`,
      [props.subject, props.state, JSON.stringify(props)]);
  }

  async get(subject: string): Promise<FixLoop | undefined> {
    const [row] = await this.db.query("SELECT data FROM fix_loops WHERE subject = $1", [subject]);
    return row ? FixLoop.restore(row.data as FixLoopProps) : undefined;
  }
}
