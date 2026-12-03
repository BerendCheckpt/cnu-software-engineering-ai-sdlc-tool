import type { DatabaseSync } from "node:sqlite";
import { Approval } from "../../../domain/classes/approval/Approval.js";
import type { ApprovalKind } from "../../../domain/types/approval/ApprovalKind.js";
import type { ApprovalStatus } from "../../../domain/types/approval/ApprovalStatus.js";
import type { IApprovalStore } from "../../../ports/interfaces/approval/IApprovalStore.js";
import type { Row } from "../../types/sqlite/Row.js";

export class SqliteApprovalStore implements IApprovalStore {
  constructor(private readonly db: DatabaseSync) {}

  save(approval: Approval): void {
    const p = approval.toProps();
    this.db
      .prepare(`INSERT INTO approvals (id, kind, target, reason, status, requested_at, decided_by, decided_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET status = excluded.status, decided_by = excluded.decided_by,
                  decided_at = excluded.decided_at`)
      .run(p.id, p.kind, p.target, p.reason, p.status, p.requestedAt, p.decidedBy ?? null, p.decidedAt ?? null);
  }

  get(id: string): Approval | undefined {
    const row = this.db.prepare("SELECT * FROM approvals WHERE id = ?").get(id) as Row | undefined;
    return row ? this.toApproval(row) : undefined;
  }

  pending(): Approval[] {
    const rows = this.db.prepare("SELECT * FROM approvals WHERE status = 'pending' ORDER BY requested_at").all() as Row[];
    return rows.map((r) => this.toApproval(r));
  }

  open(): Approval[] {
    const rows = this.db
      .prepare("SELECT * FROM approvals WHERE status IN ('pending', 'approved') ORDER BY requested_at").all() as Row[];
    return rows.map((r) => this.toApproval(r));
  }

  private toApproval(r: Row): Approval {
    return Approval.restore({
      id: String(r.id),
      kind: r.kind as ApprovalKind,
      target: String(r.target),
      reason: String(r.reason),
      status: r.status as ApprovalStatus,
      requestedAt: String(r.requested_at),
      // TEXT columns: node:sqlite returns them as strings.
      ...(r.decided_by ? { decidedBy: r.decided_by as string } : {}),
      ...(r.decided_at ? { decidedAt: r.decided_at as string } : {}),
    });
  }
}
