/**
 * Wraps text in a code span for one Markdown table cell. Line breaks become spaces and pipes are escaped, because
 * GitHub splits table cells before it reads code spans. Backslashes stay as they are: a code span shows them
 * literally, so escaping them (as `escapeTableCell` does) would print `src\\a.ts` for a Windows path.
 */
export function tableCellCode(text: string): string {
  return `\`${text.replace(/\r?\n/g, " ").replace(/\|/g, "\\|")}\``;
}
