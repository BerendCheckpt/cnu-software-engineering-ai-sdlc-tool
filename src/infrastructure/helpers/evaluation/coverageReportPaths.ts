import path from "node:path";

/** Words in the keys of the SonarQube settings that name a coverage report, for any language. */
const COVERAGE_WORDS = ["coverage", "lcov", "opencover", "dotcover", "vscoveragexml", "jacoco", "cobertura"];
const REPORT_KEY_ENDINGS = ["reportpaths", "reportspaths"];

const isCoverageKey = (key: string): boolean => {
  const lower = key.toLowerCase();
  return REPORT_KEY_ENDINGS.some((end) => lower.endsWith(end)) && COVERAGE_WORDS.some((word) => lower.includes(word));
};

/**
 * The coverage reports a repository's own `sonar-project.properties` names (`sonar.javascript.lcov.reportPaths`,
 * `sonar.python.coverage.reportPaths`, `sonar.cs.opencover.reportsPaths`, ...), as paths relative to the repository
 * with forward slashes. Only plain paths inside the repository: a wildcard, an absolute path or one that leaves the
 * repository is left out.
 */
export function coverageReportPaths(properties: ReadonlyMap<string, string>): string[] {
  const paths = new Set<string>();
  for (const [key, value] of properties) {
    if (!isCoverageKey(key)) continue;
    for (const entry of value.split(",")) {
      const file = entry.trim().replaceAll("\\", "/");
      if (!file || file.includes("*") || file.includes("?") || path.posix.isAbsolute(file) || path.win32.isAbsolute(file)) continue;
      const normal = path.posix.normalize(file);
      if (normal === "." || normal === ".." || normal.startsWith("../")) continue;
      paths.add(normal);
    }
  }
  return [...paths];
}
