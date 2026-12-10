/**
 * The language of a rule from the part before its first `:`, lower-case: SonarQube's rule repositories, and the
 * `nuget:` advisories. A prefix that is missing here says nothing about the language.
 */
export const RULE_PREFIX_LANGUAGES: Readonly<Record<string, string>> = {
  javascript: "javascript",
  jssecurity: "javascript",
  typescript: "typescript",
  tssecurity: "typescript",
  python: "python",
  pythonsecurity: "python",
  csharpsquid: "csharp",
  "roslyn.sonaranalyzer.security.cs": "csharp",
  nuget: "csharp",
};
