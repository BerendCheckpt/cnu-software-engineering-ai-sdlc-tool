import { describe, expect, it } from "vitest";
import { escapeTableCell } from "../src/shared/helpers/markdown/escapeTableCell.js";
import { tableCellCode } from "../src/shared/helpers/markdown/tableCellCode.js";

describe("tableCellCode", () => {
  it("keeps backslashes, since a code span shows them literally", () => {
    expect(tableCellCode("src\\a.ts:3")).toBe("`src\\a.ts:3`");
  });

  it("escapes pipes, since the table splits cells before reading code spans", () => {
    expect(tableCellCode("a|b")).toBe("`a\\|b`");
  });

  it("turns line breaks into spaces", () => {
    expect(tableCellCode("one\r\ntwo")).toBe("`one two`");
  });
});

describe("escapeTableCell", () => {
  it("leaves plain text unchanged", () => {
    expect(escapeTableCell("2 tests failed: build ok")).toBe("2 tests failed: build ok");
  });

  it("escapes pipes", () => {
    expect(escapeTableCell("a|b|c")).toBe("a\\|b\\|c");
  });

  it("escapes backslashes", () => {
    expect(escapeTableCell("C:\\work\\a.ts")).toBe("C:\\\\work\\\\a.ts");
  });

  it("keeps a backslash followed by a pipe inside the cell", () => {
    // Input a\|b: the backslash and the pipe are each escaped, so the pipe never becomes a cell break.
    expect(escapeTableCell("a\\|b")).toBe("a\\\\\\|b");
  });

  it("turns line breaks into spaces", () => {
    expect(escapeTableCell("one\ntwo\r\nthree")).toBe("one two three");
  });

  it("keeps every escaped row at the same number of cells", () => {
    const row = `| ${escapeTableCell("x\\|y\\\\|z")} |`;
    // A cell break is a pipe preceded by an even number of backslashes.
    const breaks = row.match(/(?<!\\)(?:\\\\)*\|/g) ?? [];
    expect(breaks).toHaveLength(2);
  });
});
