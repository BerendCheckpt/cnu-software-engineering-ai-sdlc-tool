import type { StageName } from "../../types/quality/StageName.js";
import type { Finding } from "../cleanup/Finding.js";

/** The quality gate's answer: passed only when every stage ran, nothing blocks and nothing was left unread. */
export interface GateVerdict {
  passed: boolean;
  blocking: Finding[];
  notRun: StageName[];
  /** What a tool could not look at; any limitation fails the gate, so nothing passes unseen. */
  limitations: string[];
}
