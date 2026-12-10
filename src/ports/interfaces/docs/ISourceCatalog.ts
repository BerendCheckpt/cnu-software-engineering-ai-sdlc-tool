import type { DocSource } from "../../../domain/interfaces/docs/DocSource.js";
import type { FrameworkRule } from "../../../domain/interfaces/docs/FrameworkRule.js";
import type { AnchorStyle } from "../../../domain/types/docs/AnchorStyle.js";

/** The source manifest: which pages exist, and which hosts docs and repositories may come from. */
export interface ISourceCatalog {
  docHosts(): string[];
  repositoryHosts(): string[];
  find(sourceId: string): DocSource | undefined;
  all(): DocSource[];
  /** Per framework: the languages it documents and what it needs of a repository (ADR 0017). */
  frameworks(): Readonly<Record<string, FrameworkRule>>;
  /** Per allowed host: how it turns a heading into its `#id`. A host without one gets no section anchors. */
  anchorStyles(): Readonly<Record<string, AnchorStyle>>;
}
