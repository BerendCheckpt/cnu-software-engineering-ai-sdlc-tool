import { SEVERITIES } from "../../constants/quality/SEVERITIES.js";
import type { Finding } from "../../interfaces/cleanup/Finding.js";
import type { CleanupLevel } from "../../types/cleanup/CleanupLevel.js";
import type { Severity } from "../../types/quality/Severity.js";
import { isGated } from "../quality/isGated.js";
import { normalizeSeverity } from "../quality/normalizeSeverity.js";

/** The lowest severity each level requires. HIGH and BLOCKER are required at every level. */
const LEVEL_FLOOR: Record<CleanupLevel, Severity> = { verbose: "LOW", medium: "MEDIUM", high: "HIGH" };

/**
 * True when a task must fix this finding at `level` (ADR 0014). INFO is never required. For SonarQube and the
 * linters the engineer's level decides whether MEDIUM and LOW count; HIGH and BLOCKER always do. Findings of other
 * tools (secrets, vulnerable dependencies) are always required.
 */
export function isRequired(f: Finding, level: CleanupLevel): boolean {
  if (!isGated(f)) return true;
  const severity = normalizeSeverity(f.severity);
  if (severity === "INFO") return false;
  return SEVERITIES.indexOf(severity) <= SEVERITIES.indexOf(LEVEL_FLOOR[level]);
}
