/**
 * The text with each Markdown link `[title](url)` replaced by its title, as in a heading that links to itself on MDN.
 * A title or url ends at a line break. One pass: a `[` that does not start a link is skipped up to the `]`, `)` or line
 * break that ended the attempt, since every `[` before that point would end there too. A regular expression retried
 * from each `[` takes quadratic time on a heading full of brackets.
 */
export function withoutLinks(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf("[", i);
    if (open < 0) break;
    const close = endOf(text, open + 1, "]");
    // No `]` and no line break left: no link can start from here on.
    if (close < 0) break;
    let stop = close;
    if (text[close] === "]" && text[close + 1] === "(") {
      const end = endOf(text, close + 2, ")");
      // No `)` and no line break left: no link can end from here on.
      if (end < 0) break;
      if (text[end] === ")") {
        out += text.slice(i, open) + text.slice(open + 1, close);
        i = end + 1;
        continue;
      }
      stop = end;
    }
    out += text.slice(i, stop + 1);
    i = stop + 1;
  }
  return out + text.slice(i);
}

/** The index of `char` or of the first line break from `from` on, whichever comes first; -1 when neither does. */
function endOf(text: string, from: number, char: string): number {
  for (let i = from; i < text.length; i++) if (text[i] === char || text[i] === "\n") return i;
  return -1;
}
