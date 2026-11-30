/**
 * Makes text safe for one Markdown table cell: line breaks become spaces, and backslashes and pipes are escaped.
 * Backslashes are escaped in the same pass as pipes, so input like `a\|b` cannot turn an escaped pipe into a cell break.
 */
export function escapeTableCell(text: string): string {
  return text.replace(/\r?\n/g, " ").replace(/[\\|]/g, "\\$&");
}
