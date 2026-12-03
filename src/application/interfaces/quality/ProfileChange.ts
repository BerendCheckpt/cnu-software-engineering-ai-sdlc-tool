import type { Language } from "../../../shared/types/workspace/Language.js";

/** How one profile file or devDependency compares with the repository, or what `apply` did with it. */
export interface ProfileChange {
  language: Language;
  kind: "file" | "devDependency";
  /** The file's path in the repository, or the package name. */
  name: string;
  status: "missing" | "added" | "same" | "differs";
  /** For a devDependency: the profile's pinned version. */
  version?: string;
}
