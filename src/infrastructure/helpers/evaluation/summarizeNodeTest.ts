import type { TestCounts } from "../../../domain/interfaces/evaluation/TestCounts.js";

const NOT_OK = /^not ok \d+ - /;

const DURATION = /^\([\d.]+m?s\)$/;

/**
 * Counts from the node:test spec or TAP summary ("ℹ tests 12" / "# tests 12", and the same for fail). Failing test
 * lines are scanned as plain strings, so long tool output can never make a regular expression backtrack.
 */
export function summarizeNodeTest(output: string): TestCounts | undefined {
  const count = (name: string) => {
    const m = new RegExp(`^(?:ℹ|#) ${name} (\\d+)\\s*$`, "m").exec(output);
    return m ? Number(m[1]) : undefined;
  };
  const total = count("tests");
  const failed = count("fail");
  if (total === undefined || failed === undefined) return undefined;
  const failing = output.split(/\r?\n/).map(failingName).filter((name): name is string => name !== undefined)
    .filter((name, i, all) => name !== "failing tests:" && all.indexOf(name) === i);
  return { total, failed, failing };
}

/** The name on a `✖ name (1.2ms)` or `not ok 3 - name` line, without its duration. */
function failingName(raw: string): string | undefined {
  const line = raw.trim();
  const marker = line.startsWith("✖ ") ? "✖ " : NOT_OK.exec(line)?.[0];
  if (!marker) return undefined;
  let name = line.slice(marker.length);
  const open = name.lastIndexOf(" (");
  if (open > 0 && DURATION.test(name.slice(open + 1))) name = name.slice(0, open);
  return name.trim() || undefined;
}
