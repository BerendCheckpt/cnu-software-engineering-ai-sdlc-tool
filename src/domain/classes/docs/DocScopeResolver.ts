import type { DocScope } from "../../interfaces/docs/DocScope.js";
import type { DocSource } from "../../interfaces/docs/DocSource.js";
import type { FrameworkRule } from "../../interfaces/docs/FrameworkRule.js";
import type { RepositoryStack } from "../../interfaces/docs/RepositoryStack.js";

const LATEST = "latest";

const ANY = "any";

/**
 * Which documentation may be linked to a finding of a language, in a repository (ADR 0017):
 * - the frameworks of `config/sources.yaml` that document that language and, when they require a part of the stack
 *   (`aspnetcore`), only if the repository uses it;
 * - at the repository's version, when the framework takes its version from the stack and the stack knows it;
 *   otherwise only at the framework's latest version. `any` always applies.
 * No framework means no link: a wrong link is worse than none.
 */
export class DocScopeResolver {
  private readonly latest = new Map<string, string>();

  constructor(private readonly frameworks: Readonly<Record<string, FrameworkRule>>, sources: readonly DocSource[]) {
    const versions = new Map<string, Set<string>>();
    for (const s of sources) versions.set(s.framework, (versions.get(s.framework) ?? new Set()).add(s.version));
    for (const [framework, found] of versions) this.latest.set(framework, DocScopeResolver.latestOf(found));
  }

  /** Without a stack (a search by language alone), every framework of the language counts, at its latest version. */
  scopesFor(language: string, stack?: RepositoryStack): DocScope[] {
    const wanted = language.toLowerCase();
    const scopes: DocScope[] = [];
    for (const [framework, rule] of Object.entries(this.frameworks)) {
      if (!rule.languages.some((l) => l.toLowerCase() === wanted)) continue;
      if (stack && rule.requires && !stack.components.has(rule.requires.toLowerCase())) continue;
      const known = rule.versionFrom ? stack?.components.get(rule.versionFrom.toLowerCase()) : undefined;
      const versions = known ? [known, LATEST, ANY] : [this.latest.get(framework) ?? LATEST, ANY];
      scopes.push({ framework, versions: [...new Set(versions)] });
    }
    return scopes;
  }

  /** `latest` when the framework has it, else its highest numeric version, else `any`. */
  private static latestOf(versions: Set<string>): string {
    if (versions.has(LATEST)) return LATEST;
    const numeric = [...versions].filter((v) => /^\d+(\.\d+)*$/.test(v));
    if (!numeric.length) return ANY;
    return numeric.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0] ?? ANY;
  }
}
