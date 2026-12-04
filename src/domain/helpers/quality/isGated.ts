import type { Finding } from "../../interfaces/cleanup/Finding.js";
import { isLinterSource } from "./isLinterSource.js";
import { isSonar } from "./isSonar.js";

/** True for findings the quality policy decides on: SonarQube's and the linters' (ADR 0014). */
export function isGated(f: Finding): boolean {
  return isSonar(f) || isLinterSource(f.source);
}
