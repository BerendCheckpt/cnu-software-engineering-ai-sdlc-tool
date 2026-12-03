import path from "node:path";
import type { IProfileSource } from "../../../ports/interfaces/quality/IProfileSource.js";
import { detectLanguages } from "../../../shared/helpers/workspace/detectLanguages.js";
import { profilePath } from "../../../shared/helpers/workspace/profilePath.js";
import { writeTextFile } from "../../../shared/helpers/workspace/writeTextFile.js";

/**
 * Puts the aisdlc profiles of the languages a workspace holds into its `.aisdlc/profiles/`, where the linters read
 * them (ADR 0014). `.aisdlc` is never committed or scanned.
 */
export function installProfiles(workspace: string, profiles: IProfileSource): void {
  for (const language of detectLanguages(workspace)) {
    for (const file of profiles.profile(language).check) {
      writeTextFile(path.join(workspace, profilePath(language, file.path)), file.content);
    }
  }
}
