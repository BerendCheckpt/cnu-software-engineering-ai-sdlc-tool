import type { Language } from "../../../shared/types/workspace/Language.js";
import type { ProfileFile } from "./ProfileFile.js";

/** The aisdlc linter profile for one language (ADR 0014), as developers manage it in config/quality/profiles. */
export interface QualityProfile {
  language: Language;
  /** Always used by the quality check, whatever the repository configures. */
  check: ProfileFile[];
  /** Written into a repository that lacks them, by `quality profile apply`. */
  apply: ProfileFile[];
  /** Packages the profile needs in the repository, pinned (npm devDependencies). */
  devDependencies: Record<string, string>;
}
