import { AISDLC_DIR } from "../../constants/workspace/AISDLC_DIR.js";
import type { Language } from "../../types/workspace/Language.js";

/** Where the quality check puts a profile file in the checked copy, as a forward-slash path from its root. */
export function profilePath(language: Language, file: string): string {
  return `${AISDLC_DIR}/profiles/${language}/${file}`;
}
