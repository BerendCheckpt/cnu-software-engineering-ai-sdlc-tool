import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * The settings in a repository's own `sonar-project.properties`, or an empty map when it has none. It reads the Java
 * properties format as far as SonarQube files use it: `key=value` or `key: value`, `#` and `!` comments, and a
 * trailing backslash that continues a value on the next line.
 */
export function readSonarProperties(workspace: string): Map<string, string> {
  const file = path.join(workspace, "sonar-project.properties");
  const properties = new Map<string, string>();
  if (!existsSync(file)) return properties;
  const lines = readFileSync(file, "utf8").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    let line = (lines[i] ?? "").trim();
    if (!line || line.startsWith("#") || line.startsWith("!")) continue;
    while (line.endsWith("\\") && i + 1 < lines.length) line = line.slice(0, -1) + (lines[++i] ?? "").trim();
    const separator = line.search(/[=:]/);
    if (separator <= 0) continue;
    properties.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }
  return properties;
}
