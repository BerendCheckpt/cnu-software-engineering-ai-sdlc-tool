import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { QualityProfile } from "../../../domain/interfaces/quality/QualityProfile.js";
import type { IProfileSource } from "../../../ports/interfaces/quality/IProfileSource.js";
import type { Language } from "../../../shared/types/workspace/Language.js";
import { loadYaml } from "../../helpers/config/loadYaml.js";

/** A plain file name in the profile folder, or a forward-slash path inside the repository: never `..` or absolute. */
const RelativePath = z.string().regex(/^[\w.-]+(\/[\w.-]+)*$/).refine((p) => !p.split("/").includes(".."));

const Manifest = z.object({
  check: z.array(RelativePath),
  apply: z.record(RelativePath, RelativePath),
  devDependencies: z.record(z.string().min(1), z.string().regex(/^\d+\.\d+\.\d+$/)).default({}),
});

/** The profiles in `config/quality/profiles/<language>/`, each described by its `profile.yaml`. */
export class FileProfileSource implements IProfileSource {
  constructor(private readonly folder: string) {}

  profile(language: Language): QualityProfile {
    const root = path.join(this.folder, language);
    const manifest = loadYaml(path.join(root, "profile.yaml"), Manifest);
    const read = (file: string) => readFileSync(path.join(root, file), "utf8");
    return {
      language,
      check: manifest.check.map((file) => ({ path: file, content: read(file) })),
      apply: Object.entries(manifest.apply).map(([target, file]) => ({ path: target, content: read(file) })),
      devDependencies: manifest.devDependencies,
    };
  }
}
