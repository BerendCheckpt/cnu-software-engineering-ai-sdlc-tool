import type { Finding } from "../../interfaces/cleanup/Finding.js";
import { isLinterSource } from "./isLinterSource.js";

/** True for a finding from the first quality stage: a linter or the profile check (ADR 0014). */
export function isLintFinding(f: Finding): boolean {
  return isLinterSource(f.source);
}
