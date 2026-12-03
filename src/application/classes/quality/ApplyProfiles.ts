import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import type { QualityProfile } from "../../../domain/interfaces/quality/QualityProfile.js";
import type { IProfileSource } from "../../../ports/interfaces/quality/IProfileSource.js";
import { detectLanguages } from "../../../shared/helpers/workspace/detectLanguages.js";
import { writeTextFile } from "../../../shared/helpers/workspace/writeTextFile.js";
import type { ProfileChange } from "../../interfaces/quality/ProfileChange.js";

interface PackageJson { devDependencies?: Record<string, string>; dependencies?: Record<string, string> }

/**
 * `quality profile diff | apply` (ADR 0014): compares a repository with the aisdlc profiles of the languages it holds,
 * and writes only what is missing: profile files, and the pinned devDependencies in package.json. A file or version
 * that differs is never overwritten; it is listed. The quality check uses the profiles either way; this is for the
 * developer's IDE and local runs.
 */
export class ApplyProfiles {
  constructor(private readonly profiles: IProfileSource) {}

  diff(repository: string): ProfileChange[] {
    return this.profilesFor(repository).flatMap((profile) => this.compare(repository, profile));
  }

  execute(repository: string): ProfileChange[] {
    const changes = this.diff(repository);
    for (const profile of this.profilesFor(repository)) {
      for (const file of profile.apply) {
        if (!existsSync(path.join(repository, file.path))) writeTextFile(path.join(repository, file.path), file.content);
      }
      const missing = changes.filter((c) => c.language === profile.language && c.kind === "devDependency" && c.status === "missing");
      if (missing.length) this.addDevDependencies(repository, Object.fromEntries(missing.map((c) => [c.name, c.version ?? ""])));
    }
    return changes.map((c) => (c.status === "missing" ? { ...c, status: "added" as const } : c));
  }

  private profilesFor(repository: string): QualityProfile[] {
    const languages = detectLanguages(repository);
    if (!languages.length) throw new DomainError(`No .NET, JavaScript/TypeScript or Python project found in ${repository}.`);
    return languages.map((language) => this.profiles.profile(language));
  }

  private compare(repository: string, profile: QualityProfile): ProfileChange[] {
    const files = profile.apply.map((file): ProfileChange => {
      const target = path.join(repository, file.path);
      const status = !existsSync(target) ? "missing" : sameText(readFileSync(target, "utf8"), file.content) ? "same" : "differs";
      return { language: profile.language, kind: "file", name: file.path, status };
    });
    const declared = Object.entries(profile.devDependencies);
    if (!declared.length) return files;
    const pkg = this.readPackage(repository);
    const installed = { ...pkg.dependencies, ...pkg.devDependencies };
    const packages = declared.map(([name, version]): ProfileChange => {
      const current = installed[name];
      const status = current === undefined ? "missing" : current === version ? "same" : "differs";
      return { language: profile.language, kind: "devDependency", name, status, version };
    });
    return [...files, ...packages];
  }

  private readPackage(repository: string): PackageJson {
    return JSON.parse(readFileSync(path.join(repository, "package.json"), "utf8")) as PackageJson;
  }

  /** Adds the packages to devDependencies, keeping package.json's indentation and line endings. */
  private addDevDependencies(repository: string, packages: Record<string, string>): void {
    const file = path.join(repository, "package.json");
    const text = readFileSync(file, "utf8");
    const pkg = JSON.parse(text) as PackageJson & Record<string, unknown>;
    const devDependencies = { ...pkg.devDependencies, ...packages };
    pkg.devDependencies = Object.fromEntries(Object.entries(devDependencies).sort(([a], [b]) => a.localeCompare(b)));
    const indent = /^([ \t]+)"/m.exec(text)?.[1] ?? "  ";
    const newline = text.includes("\r\n") ? "\r\n" : "\n";
    writeFileSync(file, JSON.stringify(pkg, null, indent).replaceAll("\n", newline) + newline);
  }
}

/** Line endings do not make a profile file differ: git may check files out with CRLF. */
function sameText(a: string, b: string): boolean {
  return a.replaceAll("\r\n", "\n") === b.replaceAll("\r\n", "\n");
}
