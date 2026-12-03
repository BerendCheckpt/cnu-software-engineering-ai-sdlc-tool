import type { FixLoop } from "../../../domain/classes/quality/FixLoop.js";

export interface IFixLoopStore {
  save(loop: FixLoop): Promise<void>;
  get(subject: string): Promise<FixLoop | undefined>;
}
