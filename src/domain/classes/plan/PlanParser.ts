import type { PlanStep } from "../../interfaces/plan/PlanStep.js";

const NUMBERED = /^ {0,3}\d{1,3}[.)][ \t]+(\S.*)$/;
const BULLET = /^ {0,3}[-*+][ \t]+(\S.*)$/;
const HEADING = /^#{2,6}[ \t]+(\S.*)$/;
const FENCE = /^ {0,3}(?:```|~~~)/;
const MAX_STEPS = 50;
const MAX_STEP_LENGTH = 500;

/**
 * The steps of a Markdown plan, without a model: its top-level numbered items; without those, its top-level bullets;
 * without those, its headings. Indented lines below an item (sub-steps, details) belong to it; code blocks are left
 * out. At most 50 steps, each cut at 500 characters, so a long plan cannot flood the check.
 */
export class PlanParser {
  steps(markdown: string): PlanStep[] {
    const lines = this.withoutCode(markdown.replaceAll("\r\n", "\n").split("\n"));
    const items = [NUMBERED, BULLET].map((pattern) => this.items(lines, pattern)).find((found) => found.length > 0)
      ?? this.headings(lines);
    return items.slice(0, MAX_STEPS).map((text, index) => ({ number: index + 1, text }));
  }

  private items(lines: readonly string[], pattern: RegExp): string[] {
    const items: string[][] = [];
    let current: string[] | undefined;
    for (const line of lines) {
      const start = pattern.exec(line);
      if (start) {
        current = [start[1] ?? ""];
        items.push(current);
      } else if (current && /^\s{2,}\S/.test(line)) {
        current.push(line.trim());
      } else if (line.trim()) {
        current = undefined;
      }
    }
    return items.map((parts) => this.clean(parts.join(" "))).filter(Boolean);
  }

  private headings(lines: readonly string[]): string[] {
    return lines.flatMap((line) => {
      const heading = HEADING.exec(line);
      return heading ? [this.clean(heading[1] ?? "")] : [];
    }).filter(Boolean);
  }

  private withoutCode(lines: readonly string[]): string[] {
    let inCode = false;
    return lines.filter((line) => {
      if (FENCE.test(line)) {
        inCode = !inCode;
        return false;
      }
      return !inCode;
    });
  }

  private clean(text: string): string {
    // Bold and code marks only: `order_id` keeps its underscore, so it stays the identifier it was.
    return text.replaceAll(/\*\*|__|`/g, "").replaceAll(/\s+/g, " ").trim().slice(0, MAX_STEP_LENGTH);
  }
}
