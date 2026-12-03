import type { QualityProfile } from "../../../domain/interfaces/quality/QualityProfile.js";
import type { Language } from "../../../shared/types/workspace/Language.js";

/** Where the linter profiles come from: aisdlc's own config today, an organization source later. */
export interface IProfileSource {
  profile(language: Language): QualityProfile;
}
