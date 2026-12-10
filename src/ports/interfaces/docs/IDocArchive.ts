import type { DocSource } from "../../../domain/interfaces/docs/DocSource.js";
import type { ArchivedPage } from "./ArchivedPage.js";

/** Keeps downloaded pages as read-only files, for humans to open and for audit. */
export interface IDocArchive {
  /** `fetchedAt` is when the page was downloaded: now, unless a page the index already held is archived. */
  write(source: DocSource, markdown: string, fetchedAt?: string): string;
  /** The page as it was downloaded, or undefined when it is not archived. */
  read(source: DocSource): ArchivedPage | undefined;
}
