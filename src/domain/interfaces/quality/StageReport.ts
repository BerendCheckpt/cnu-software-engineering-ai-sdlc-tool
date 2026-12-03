import type { StageName } from "../../types/quality/StageName.js";
import type { Finding } from "../cleanup/Finding.js";

/** What one quality stage did: whether it ran, and what it found. */
export interface StageReport {
  stage: StageName;
  ran: boolean;
  findings: Finding[];
}
