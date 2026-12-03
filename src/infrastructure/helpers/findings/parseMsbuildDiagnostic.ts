import type { MsbuildDiagnostic } from "../../interfaces/findings/MsbuildDiagnostic.js";

/**
 * Reads `path(line,col): warning CA1822: message [project]` (or `error`, or `CSC : error CS…` without a location).
 * Plain string scanning, so long build output can never make it backtrack. Other lines give undefined.
 */
export function parseMsbuildDiagnostic(raw: string): MsbuildDiagnostic | undefined {
  const line = raw.trim();
  const levels = ["error", "warning"] as const;
  const found = levels
    .map((level) => ({ level, at: line.indexOf(`: ${level} `) }))
    .filter((f) => f.at > 0)
    .sort((a, b) => a.at - b.at)[0];
  if (!found) return undefined;
  const head = line.slice(0, found.at).trim();
  const rest = line.slice(found.at + found.level.length + 3);
  const colon = rest.indexOf(": ");
  if (colon <= 0) return undefined;
  const code = rest.slice(0, colon).trim();
  let message = rest.slice(colon + 2).trim();
  const project = message.lastIndexOf(" [");
  if (project > 0 && message.endsWith("]")) message = message.slice(0, project);
  const open = head.lastIndexOf("(");
  if (open > 0 && head.endsWith(")")) {
    const lineNumber = Number(head.slice(open + 1, -1).split(",")[0]);
    return { file: head.slice(0, open), ...(lineNumber > 0 ? { line: lineNumber } : {}), level: found.level, code, message };
  }
  return { file: "", level: found.level, code, message };
}
