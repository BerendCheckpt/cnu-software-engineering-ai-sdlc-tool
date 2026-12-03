import type { IFindingSource } from "../cleanup/IFindingSource.js";

/** A linter of the first quality stage (ADR 0014): one class per tool. */
export interface ILinter extends IFindingSource {
  /** True when the workspace holds code this linter checks. */
  appliesTo(workspace: string): boolean;
}
