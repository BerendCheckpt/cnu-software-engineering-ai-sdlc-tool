import type { IFindingSource } from "../../interfaces/cleanup/IFindingSource.js";
import type { ILinter } from "../../interfaces/quality/ILinter.js";

/** True for a finding source that only applies to some workspaces (a linter, ADR 0014). */
export function isLinter(source: IFindingSource): source is ILinter {
  return "appliesTo" in source && typeof source.appliesTo === "function";
}
