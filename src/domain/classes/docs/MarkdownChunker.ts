import type { DocChunk } from "../../interfaces/docs/DocChunk.js";
import type { DocSource } from "../../interfaces/docs/DocSource.js";
import type { AnchorStyle } from "../../types/docs/AnchorStyle.js";
import { withoutLinks } from "../../helpers/docs/withoutLinks.js";
import { HeadingAnchor } from "./HeadingAnchor.js";

const MAX_HEADING_LEVEL = 3;

const WHITESPACE = /\s/;

const MAX_CHUNK_LINES = 60;

const AREA_SEPARATOR = " › ";

const CONTINUED = " (continued)";

/**
 * Splits a page into heading sections of at most 60 lines, so that one search hit never costs more than that
 * in a model's context. A `###` section keeps its `##` area in its heading, as `Blazor › Boot configuration`,
 * and boilerplate sections (navigation, policy) are left out. On a host with an anchor style (`config/sources.yaml`)
 * a section's URL points at its heading; elsewhere it is the page.
 */
export class MarkdownChunker {
  private readonly boilerplate: Set<string>;
  private readonly anchorStyles: Map<string, AnchorStyle>;

  constructor(boilerplateHeadings: string[] = [], anchorStyles: Readonly<Record<string, AnchorStyle>> = {}) {
    this.boilerplate = new Set(boilerplateHeadings.map((h) => h.toLowerCase()));
    this.anchorStyles = new Map(Object.entries(anchorStyles).map(([host, style]) => [host.toLowerCase(), style]));
  }

  /**
   * A page again from its sections, for a page that only the search index still holds: chunking the result gives
   * the same sections. The first section, named after the page, had no heading of its own.
   */
  static join(chunks: readonly DocChunk[], sourceId: string): string {
    const lines: string[] = [];
    let area: string | undefined;
    chunks.forEach((chunk, i) => {
      if (chunk.heading.endsWith(CONTINUED)) {
        lines.push(chunk.content);
        return;
      }
      if (i === 0 && chunk.heading === sourceId) {
        lines.push(chunk.content, "");
        return;
      }
      const separator = chunk.heading.indexOf(AREA_SEPARATOR);
      if (separator < 0) {
        area = chunk.heading;
        lines.push(`## ${chunk.heading}`, "", chunk.content, "");
        return;
      }
      const owner = chunk.heading.slice(0, separator);
      if (owner !== area) {
        area = owner;
        lines.push(`## ${owner}`, "");
      }
      lines.push(`### ${chunk.heading.slice(separator + AREA_SEPARATOR.length)}`, "", chunk.content, "");
    });
    return lines.join("\n").trimEnd();
  }

  /** The `##` area a section belongs to: the part of its heading before ` › `. */
  static areaOf(heading: string): string {
    const area = heading.split(AREA_SEPARATOR)[0] ?? heading;
    return area.endsWith(CONTINUED) ? area.slice(0, -CONTINUED.length) : area;
  }

  chunk(source: DocSource, markdown: string): DocChunk[] {
    const chunks: DocChunk[] = [];
    const style = this.anchorStyles.get(new URL(source.url).hostname.toLowerCase());
    const anchors = style ? new HeadingAnchor(style) : undefined;
    let heading = source.id;
    let url = source.url;
    let area: string | undefined;
    let skipped = false;
    let lines: string[] = [];

    const flush = () => {
      const content = lines.join("\n").trim();
      if (content && !skipped) chunks.push(...this.split(source, heading, content, url));
      lines = [];
    };

    let fence: string | undefined;
    for (const line of markdown.split(/\r?\n/)) {
      // A `#` line inside a ``` or ~~~ block is code, such as a shell comment, never a heading.
      const marker = MarkdownChunker.fenceOf(line);
      if (marker && (!fence || marker.startsWith(fence))) fence = fence ? undefined : marker;
      const parsed = fence || marker ? undefined : MarkdownChunker.heading(line);
      if (parsed) {
        flush();
        const { level, title } = parsed;
        // Every heading counts for the numbering of repeated ids, also one that is left out.
        url = anchors ? `${source.url}#${anchors.next(title)}` : source.url;
        if (level <= 2) area = level === 2 ? title : undefined;
        heading = level === 3 && area ? `${area}${AREA_SEPARATOR}${title}` : title;
        // A `###` under a boilerplate `##` is boilerplate too.
        skipped = this.isBoilerplate(title) || (level === 3 && area !== undefined && this.isBoilerplate(area));
      } else {
        lines.push(line);
      }
    }
    flush();
    return chunks;
  }

  /**
   * A `#`, `##` or `###` heading: the hashes, at least one space, then the title without trailing spaces and
   * closing hashes. A link in it keeps only its text, as MDN's headings link to themselves (`[Tools](#tools)`).
   * Plain string scanning, so a long line can never make it backtrack.
   */
  private static heading(line: string): { level: number; title: string } | undefined {
    let level = 0;
    while (line[level] === "#") level++;
    if (level === 0 || level > MAX_HEADING_LEVEL || !WHITESPACE.test(line[level] ?? "")) return undefined;
    let title = line.slice(level).trim();
    while (title.endsWith("#")) title = title.slice(0, -1);
    title = withoutLinks(title.trimEnd()).trim();
    return title ? { level, title } : undefined;
  }

  /** The ``` or ~~~ run that opens or closes a code block on this line (up to 3 spaces in), if it is one. */
  private static fenceOf(line: string): string | undefined {
    let start = 0;
    while (start < 3 && line[start] === " ") start++;
    const char = line[start];
    if (char !== "`" && char !== "~") return undefined;
    let end = start;
    while (line[end] === char) end++;
    return end - start >= 3 ? line.slice(start, end) : undefined;
  }

  private isBoilerplate(title: string): boolean {
    return this.boilerplate.has(title.toLowerCase());
  }

  private split(source: DocSource, heading: string, content: string, url: string): DocChunk[] {
    const lines = content.split("\n");
    const parts: DocChunk[] = [];
    for (let start = 0; start < lines.length; start += MAX_CHUNK_LINES) {
      parts.push({
        sourceId: source.id,
        heading: start === 0 ? heading : `${heading}${CONTINUED}`,
        content: lines.slice(start, start + MAX_CHUNK_LINES).join("\n"),
        url,
      });
    }
    return parts;
  }
}
