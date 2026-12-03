import { Approval } from "../../../domain/classes/approval/Approval.js";
import type { ApprovalKind } from "../../../domain/types/approval/ApprovalKind.js";
import type { ApprovalStatus } from "../../../domain/types/approval/ApprovalStatus.js";
import type { IApprovalStore } from "../../../ports/interfaces/approval/IApprovalStore.js";
import type { Row } from "../../types/postgres/Row.js";
import type { PostgresDatabase } from "./PostgresDatabase.js";

export class PostgresApprovalStore implements IApprovalStore {
  constructor(private readonly db: PostgresDatabase) {}

  async save(approval: Approval): Promise<void> {
    const p = approval.toProps();
    await this.db.query(
      `INSERT INTO approvals (id, kind, target, reason, status, requested_at, decided_by, decided_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, decided_by = EXCLUDED.decided_by,
         decided_at = EXCLUDED.decided_at`,
      [p.id, p.kind, p.target, p.reason, p.status, p.requestedAt, p.decidedBy ?? null, p.decidedAt ?? null]);
  }

  async get(id: string): Promise<Approval | undefined> {
    const [row] = await this.db.query("SELECT * FROM approvals WHERE id = $1", [id]);
    return row ? this.toApproval(row) : undefined;
  }

  async pending(): Promise<Approval[]> {
    const rows = await this.db.query("SELECT * FROM approvals WHERE status = 'pending' ORDER BY requested_at, id");
    return rows.map((r) => this.toApproval(r));
  }

  async open(): Promise<Approval[]> {
    const rows = await this.db.query(
      "SELECT * FROM approvals WHERE status IN ('pending', 'approved') ORDER BY requested_at, id");
    return rows.map((r) => this.toApproval(r));
  }

  private toApproval(r: Row): Approval {
    const decidedBy = typeof r.decided_by === "string" && r.decided_by ? r.decided_by : undefined;
    const decidedAt = typeof r.decided_at === "string" && r.decided_at ? r.decided_at : undefined;
    return Approval.restore({
      id: String(r.id),
      kind: r.kind as ApprovalKind,
      target: String(r.target),
      reason: String(r.reason),
      status: r.status as ApprovalStatus,
      requestedAt: String(r.requested_at),
      ...(decidedBy ? { decidedBy } : {}),
      ...(decidedAt ? { decidedAt } : {}),
    });
  }
}
