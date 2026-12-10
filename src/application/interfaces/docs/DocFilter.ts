/** What a documentation search is narrowed to; each part is optional. A version needs a framework or a language. */
export interface DocFilter {
  framework?: string;
  version?: string;
  /** The language's frameworks of `config/sources.yaml`, at their latest version (ADR 0017). */
  language?: string;
}
