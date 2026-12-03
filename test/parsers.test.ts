import { describe, expect, it } from "vitest";
import { MarkdownChunker } from "../src/domain/classes/docs/MarkdownChunker.js";
import { samePath } from "../src/domain/helpers/repository/samePath.js";
import { summarize } from "../src/infrastructure/helpers/evaluation/summarize.js";
import { summarizeNodeTest } from "../src/infrastructure/helpers/evaluation/summarizeNodeTest.js";

const source = { id: "src", framework: "dotnet", version: "10", url: "https://example.invalid/doc" };

/** Long input that made the old backtracking expressions slow. */
const HOSTILE = " ".repeat(50_000) + "x";

describe("parsers without backtracking (SonarQube S8786)", () => {
  it("reads Vitest counts and failing names, without durations", () => {
    const output = [
      " FAIL  test/a.test.ts > suite > breaks 12ms",
      " × test/b.test.ts > other",
      "      Tests  2 failed | 3 passed (5)",
    ].join("\n");
    expect(summarize(output)).toEqual({
      total: 5, failed: 2, failing: ["test/a.test.ts > suite > breaks", "test/b.test.ts > other"],
    });
  });

  it("finds no Vitest summary in hostile output, quickly", () => {
    const started = Date.now();
    expect(summarize(`Tests${HOSTILE}\nFAIL${HOSTILE}`)).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("reads node:test counts and failing names, without durations", () => {
    const output = ["✖ adds numbers (1.5ms)", "not ok 2 - divides", "ℹ tests 4", "ℹ fail 2"].join("\n");
    expect(summarizeNodeTest(output)).toEqual({ total: 4, failed: 2, failing: ["adds numbers", "divides"] });
  });

  it("reads #, ## and ### headings, drops closing hashes, and ignores ####", () => {
    const markdown = "## Area ##\ntext a\n### Topic   \ntext b\n#### Not a heading\ntext c";
    const headings = new MarkdownChunker().chunk(source, markdown).map((c) => c.heading);
    expect(headings).toEqual(["Area", "Area › Topic"]);
  });

  it("does not treat a hostile line as a heading, quickly", () => {
    const started = Date.now();
    expect(new MarkdownChunker().chunk(source, `#${HOSTILE}#\nbody`).map((c) => c.heading)).toEqual(["x"]);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("compares folders with trailing separators as the same", () => {
    expect(samePath("C:\\Repo\\", "c:/repo", "win32")).toBe(true);
    expect(samePath("/srv/repo///", "/srv/repo", "linux")).toBe(true);
  });
});
