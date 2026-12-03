import type { Approval } from "../../../domain/classes/approval/Approval.js";

export interface IApprovalStore {
  save(approval: Approval): Promise<void>;
  get(id: string): Promise<Approval | undefined>;
  pending(): Promise<Approval[]>;
  /** Pending, or approved but not yet carried out (for example after a failed download). */
  open(): Promise<Approval[]>;
}
