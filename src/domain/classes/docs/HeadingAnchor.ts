import type { AnchorStyle } from "../../types/docs/AnchorStyle.js";

/** A Markdown escape such as `\_` or `\<`: the character stays, the backslash goes. */
const ESCAPE = /\\(.)/g;

/** What a hyphen-style id keeps: letters, digits, spaces, `_` and `-`. */
const NOT_HYPHEN_ID = /[^\p{L}\p{N} \t_-]/gu;

/** What an underscore-style id keeps: also dots, as in MDN's `if...else_statement`. */
const NOT_UNDERSCORE_ID = /[^\p{L}\p{N} \t_.-]/gu;

/**
 * The `#id` a documentation site gives a heading, so a link opens the section instead of the top of the page.
 * Checked against the live pages (ADR 0017):
 * - `hyphen` (learn.microsoft.com, angular.dev, vitest.dev, typescriptlang.org, xunit.net): lower-case, punctuation
 *   removed, every space becomes `-` ("Strict null & undefined" → `strict-null--undefined`).
 * - `underscore` (developer.mozilla.org): lower-case, punctuation but dots removed, runs of spaces become one `_`.
 * A heading that repeats on the page gets `-1`, `-2`, … as on xunit.net. One instance numbers one page.
 */
export class HeadingAnchor {
  private readonly seen = new Map<string, number>();

  constructor(private readonly style: AnchorStyle) {}

  static slug(title: string, style: AnchorStyle): string {
    const text = HeadingAnchor.linkTitles(title).replace(ESCAPE, "$1").replaceAll("`", "").trim().toLowerCase();
    return style === "hyphen"
      ? text.replace(NOT_HYPHEN_ID, "").replace(/[ \t]/g, "-")
      : text.replace(NOT_UNDERSCORE_ID, "").trim().replace(/[ \t]+/g, "_");
  }

  /**
   * The text with each `[title](url)` replaced by its title: only the title is part of the id. A title or url ends at
   * a line break. One pass: a `[` that does not start a link is skipped up to the `]`, `)` or line break that ended
   * the attempt, since every `[` before that point would end there too. A regular expression retried from each `[`,
   * which takes quadratic time on a heading full of brackets.
   */
  private static linkTitles(text: string): string {
    let out = "";
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf("[", i);
      if (open < 0) break;
      const close = HeadingAnchor.endOf(text, open + 1, "]");
      // No `]` and no line break left: no link can start from here on.
      if (close < 0) break;
      let stop = close;
      if (text[close] === "]" && text[close + 1] === "(") {
        const end = HeadingAnchor.endOf(text, close + 2, ")");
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
  private static endOf(text: string, from: number, char: string): number {
    for (let i = from; i < text.length; i++) if (text[i] === char || text[i] === "\n") return i;
    return -1;
  }

  /** The id of the next heading on the page, numbered when the same id came before. */
  next(title: string): string {
    const slug = HeadingAnchor.slug(title, this.style);
    const count = this.seen.get(slug) ?? 0;
    this.seen.set(slug, count + 1);
    return count ? `${slug}-${String(count)}` : slug;
  }
}
