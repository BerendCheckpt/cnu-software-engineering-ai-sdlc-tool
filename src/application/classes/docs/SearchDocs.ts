import type { DocScopeResolver } from "../../../domain/classes/docs/DocScopeResolver.js";
import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import { TextNormalizer } from "../../../domain/classes/knowledge/TextNormalizer.js";
import type { DocChunk } from "../../../domain/interfaces/docs/DocChunk.js";
import type { DocScope } from "../../../domain/interfaces/docs/DocScope.js";
import type { IDocStore } from "../../../ports/interfaces/docs/IDocStore.js";
import type { DocFilter } from "../../interfaces/docs/DocFilter.js";

const MAX_RESULTS = 5;

/** Bounded documentation search: at most 5 sections of at most 60 lines. */
export class SearchDocs {
  constructor(
    private readonly docs: IDocStore,
    private readonly resolver?: DocScopeResolver,
    private readonly normalizer = new TextNormalizer(),
  ) {}

  async execute(query: string, filter: DocFilter = {}): Promise<DocChunk[]> {
    return await this.docs.search(this.normalizer.terms(query), MAX_RESULTS, this.scopes(filter));
  }

  private scopes({ framework, version, language }: DocFilter): DocScope[] | undefined {
    const wanted = framework?.toLowerCase();
    if (language && this.resolver) {
      return this.resolver.scopesFor(language)
        .filter((s) => !wanted || s.framework === wanted)
        .map((s) => (version ? { framework: s.framework, versions: [version] } : s));
    }
    if (!wanted) {
      if (version) throw new DomainError("A version needs a framework or a language, such as --framework dotnet --version 10.");
      return undefined;
    }
    return [version ? { framework: wanted, versions: [version] } : { framework: wanted }];
  }
}
