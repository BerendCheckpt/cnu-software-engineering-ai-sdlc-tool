import type { AnchorStyle } from "../../types/docs/AnchorStyle.js";

/** `[title](url)` in a heading: only the title is part of the id. */
const LINK = /\[([^\]\n]*)\]\([^)\n]*\)/g;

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
    const text = title.replace(LINK, "$1").replace(ESCAPE, "$1").replaceAll("`", "").trim().toLowerCase();
    return style === "hyphen"
      ? text.replace(NOT_HYPHEN_ID, "").replace(/[ \t]/g, "-")
      : text.replace(NOT_UNDERSCORE_ID, "").trim().replace(/[ \t]+/g, "_");
  }

  /** The id of the next heading on the page, numbered when the same id came before. */
  next(title: string): string {
    const slug = HeadingAnchor.slug(title, this.style);
    const count = this.seen.get(slug) ?? 0;
    this.seen.set(slug, count + 1);
    return count ? `${slug}-${String(count)}` : slug;
  }
}
