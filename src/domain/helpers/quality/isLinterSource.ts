import { LINTER_SOURCES } from "../../constants/quality/LINTER_SOURCES.js";

/** True for the name of a first-stage source: a linter or the profile check (ADR 0014). */
export function isLinterSource(source: string): boolean {
  return (LINTER_SOURCES as readonly string[]).includes(source.toLowerCase());
}
