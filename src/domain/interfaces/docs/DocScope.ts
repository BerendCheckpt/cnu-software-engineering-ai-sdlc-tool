/** Which documentation a search may return: one framework, at these versions (any version when absent). */
export interface DocScope {
  framework: string;
  versions?: string[];
}
