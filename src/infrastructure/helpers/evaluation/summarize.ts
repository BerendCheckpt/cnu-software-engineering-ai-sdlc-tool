import type { TestCounts } from "../../../domain/interfaces/evaluation/TestCounts.js";

/**
 * Reads Vitest's `Tests  1 failed | 4 passed (5)` line and its `FAIL  file > suite > test` lines. Lines are scanned
 * as plain strings, so long tool output can never make a regular expression backtrack.
 */
export function summarize(output: string): TestCounts | undefined {
  const lines = output.split(/\r?\n/);
  const line = lines.map(testsLine).find((l) => l !== undefined);
  if (!line) return undefined;
  const count = (label: string) => Number(new RegExp(`(\\d+) ${label}`).exec(line)?.[1] ?? 0);
  const failing = lines.map(failingName).filter((name): name is string => name !== undefined)
    .filter((name, i, all) => all.indexOf(name) === i);
  return { total: trailingCount(line), failed: count("failed"), failing };
}

/** The part after `Tests` when the line ends in `(<digits>)`. */
function testsLine(raw: string): string | undefined {
  const line = raw.trim();
  if (!line.startsWith("Tests") || !/\s/.test(line[5] ?? "")) return undefined;
  const rest = line.slice(5).trim();
  return Number.isNaN(trailingCount(rest)) ? undefined : rest;
}

/** The number in a trailing `(<digits>)`, or NaN. */
function trailingCount(text: string): number {
  const open = text.lastIndexOf("(");
  if (open < 0 || !text.endsWith(")")) return Number.NaN;
  const digits = text.slice(open + 1, -1);
  return /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
}

/** The test name on a `FAIL` or `×` line, without a trailing duration such as `12ms`. */
function failingName(raw: string): string | undefined {
  const line = raw.trimStart();
  const marker = ["FAIL", "×"].find((m) => line.startsWith(m));
  if (!marker || !/\s/.test(line[marker.length] ?? "")) return undefined;
  let name = line.slice(marker.length).trim();
  if (name.endsWith("ms")) {
    let start = name.length - 2;
    while (start > 1 && /\d/.test(name[start - 1] ?? "")) start--;
    if (start < name.length - 2) name = name.slice(0, start);
  }
  return name.trim() || undefined;
}
