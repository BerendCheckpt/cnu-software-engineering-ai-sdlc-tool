import { LINTER_SOURCES } from "../../constants/quality/LINTER_SOURCES.js";
import type { Finding } from "../../interfaces/cleanup/Finding.js";
import { isSonar } from "./isSonar.js";

/** True for findings the quality policy decides on: SonarQube's and the linters' (ADR 0014). */
export function isGated(f: Finding): boolean {
  return isSonar(f) || (LINTER_SOURCES as readonly string[]).includes(f.source.toLowerCase());
}
