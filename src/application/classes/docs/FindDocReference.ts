import { DocRelevance } from "../../../domain/classes/docs/DocRelevance.js";
import { DocScopeResolver } from "../../../domain/classes/docs/DocScopeResolver.js";
import { findingLanguage } from "../../../domain/helpers/docs/findingLanguage.js";
import type { Finding } from "../../../domain/interfaces/cleanup/Finding.js";
import type { DocReference } from "../../../ports/interfaces/docs/DocReference.js";
import type { IDocStore } from "../../../ports/interfaces/docs/IDocStore.js";
import type { ISourceCatalog } from "../../../ports/interfaces/docs/ISourceCatalog.js";
import type { IStackDetector } from "../../../ports/interfaces/docs/IStackDetector.js";

/** How many ranked sections are checked for relevance before a finding gets no link. */
const CANDIDATES = 5;

/**
 * The documentation section a pull request links for a finding (ADR 0017): only from the frameworks of the finding's
 * language that the repository uses, at its version, and only when the section is really about the finding.
 * Otherwise none: a wrong link is worse than no link.
 */
export class FindDocReference {
  private readonly resolver: DocScopeResolver;

  constructor(
    private readonly docs: IDocStore,
    catalog: ISourceCatalog,
    private readonly stacks: IStackDetector,
    private readonly relevance = new DocRelevance(),
  ) {
    this.resolver = new DocScopeResolver(catalog.frameworks(), catalog.all());
  }

  /** Per rule, the section of the first of its findings that has one. */
  async references(workspace: string, findings: readonly Finding[]): Promise<Map<string, DocReference>> {
    const stack = this.stacks.detect(workspace);
    const references = new Map<string, DocReference>();
    for (const f of findings) {
      if (references.has(f.rule)) continue;
      const language = findingLanguage(f);
      if (!language) continue;
      const scopes = this.resolver.scopesFor(language, stack);
      if (!scopes.length) continue;
      const terms = this.relevance.queryTerms(f.message.slice(0, 300));
      const hit = (await this.docs.search(terms, CANDIDATES, scopes)).find((c) => this.relevance.isRelevant(terms, c));
      if (hit) references.set(f.rule, { heading: hit.heading, url: hit.url });
    }
    return references;
  }
}
