import { MarkdownChunker } from "../../../domain/classes/docs/MarkdownChunker.js";
import { UrlPolicy } from "../../../domain/classes/security/UrlPolicy.js";
import type { DocSource } from "../../../domain/interfaces/docs/DocSource.js";
import type { IDocArchive } from "../../../ports/interfaces/docs/IDocArchive.js";
import type { IDocStore } from "../../../ports/interfaces/docs/IDocStore.js";
import type { ISourceCatalog } from "../../../ports/interfaces/docs/ISourceCatalog.js";
import type { IndexedDocSource } from "../../../ports/interfaces/docs/IndexedDocSource.js";
import { errorMessage } from "../../../shared/helpers/errors/errorMessage.js";
import type { SyncResult } from "../../interfaces/docs/SyncResult.js";
import type { SyncSelection } from "../../interfaces/docs/SyncSelection.js";
import type { RequestApproval } from "../approval/RequestApproval.js";
import type { PullDocs } from "./PullDocs.js";

const REASON = "sync-documentation: listed in config/sources.yaml, missing from knowledge/docs";

/**
 * Brings the archive (`knowledge/docs`) and the search index in step with `config/sources.yaml` (ADR 0017):
 * - an archived page is split into sections again, so changes such as section anchors reach it without a download;
 * - a page only the index holds is written to the archive from its sections, and is never downloaded again;
 * - an indexed page the catalog no longer lists is archived, then taken out of the index;
 * - a missing page is only requested: a person approves its download (ADR 0004). One already approved is downloaded.
 * It never approves anything, so the MCP server may offer it. One page that fails does not stop the others.
 */
export class SyncDocumentation {
  constructor(
    private readonly catalog: ISourceCatalog,
    private readonly docs: IDocStore,
    private readonly archive: IDocArchive,
    private readonly requestApproval: RequestApproval,
    private readonly pullDocs: PullDocs,
    private readonly chunker = new MarkdownChunker(),
  ) {}

  async execute(selection: SyncSelection = {}): Promise<SyncResult> {
    const dryRun = selection.dryRun === true;
    const result: SyncResult = {
      dryRun, rechunked: [], archivedFromCache: [], removedFromCache: [], requested: [], downloaded: [], missing: [],
      unknown: [], failed: [],
    };
    const indexed = new Map((await this.docs.sources()).map((s) => [s.id, s]));
    const { sources, everything } = this.select(selection, result);
    // Only a selection may download; an empty id list (the CLI with no ids) is no selection.
    const selected = (selection.ids?.length ?? 0) > 0 || Boolean(selection.framework) || selection.all === true;
    const missing: DocSource[] = [];
    for (const source of sources) {
      await this.attempt(result, source.id, async () => {
        const page = this.archive.read(source);
        const cached = indexed.get(source.id);
        if (page) await this.rechunk(source, page.markdown, page.fetchedAt, result);
        else if (cached) await this.archiveFromIndex(source, cached.fetchedAt, result);
        // With no selection only what is already here is synced.
        else if (selected) missing.push(source);
      });
    }
    if (everything) await this.removeUnlisted([...indexed.values()], result);
    await this.requestMissing(missing, result);
    return result;
  }

  private select(selection: SyncSelection, result: SyncResult): { sources: DocSource[]; everything: boolean } {
    if (selection.ids?.length) {
      const sources: DocSource[] = [];
      for (const id of selection.ids) {
        const source = this.catalog.find(id);
        if (source) sources.push(source);
        else result.unknown.push(id);
      }
      return { sources, everything: false };
    }
    if (selection.framework) {
      const framework = selection.framework.toLowerCase();
      return {
        sources: this.catalog.all().filter((s) => s.framework === framework && (!selection.version || s.version === selection.version)),
        everything: false,
      };
    }
    return { sources: this.catalog.all(), everything: true };
  }

  private async rechunk(source: DocSource, markdown: string, fetchedAt: string, result: SyncResult): Promise<void> {
    const chunks = this.chunker.chunk(source, markdown);
    if (!result.dryRun) await this.docs.replaceChunks(source, chunks, fetchedAt);
    result.rechunked.push({ id: source.id, chunks: chunks.length });
  }

  private async archiveFromIndex(source: DocSource, fetchedAt: string, result: SyncResult): Promise<void> {
    const markdown = MarkdownChunker.join(await this.docs.chunksOf(source.id), source.id);
    if (!result.dryRun) this.archive.write(source, markdown, fetchedAt);
    result.archivedFromCache.push(source.id);
    await this.rechunk(source, markdown, fetchedAt, result);
  }

  private async removeUnlisted(indexed: IndexedDocSource[], result: SyncResult): Promise<void> {
    for (const source of indexed.filter((s) => !this.catalog.find(s.id))) {
      await this.attempt(result, source.id, async () => {
        if (!this.archive.read(source)) {
          const markdown = MarkdownChunker.join(await this.docs.chunksOf(source.id), source.id);
          if (!result.dryRun) this.archive.write(source, markdown, source.fetchedAt);
          result.archivedFromCache.push(source.id);
        }
        if (!result.dryRun) await this.docs.removeSource(source.id);
        result.removedFromCache.push(source.id);
      });
    }
  }

  private async requestMissing(missing: DocSource[], result: SyncResult): Promise<void> {
    const policy = new UrlPolicy(this.catalog.docHosts());
    for (const source of missing) {
      await this.attempt(result, source.id, async () => {
        policy.check(source.url);
        if (result.dryRun) {
          result.missing.push(source.id);
          return;
        }
        const approval = await this.requestApproval.execute("download", source.id, REASON);
        if (approval.status === "approved") {
          // A person approved it earlier and the download failed: carrying it out needs no new decision.
          result.downloaded.push({ id: source.id, chunks: (await this.pullDocs.execute(approval.id)).chunks });
        } else {
          result.requested.push({ id: source.id, approvalId: approval.id });
        }
      });
    }
  }

  private async attempt(result: SyncResult, id: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      result.failed.push({ id, error: errorMessage(error) });
    }
  }
}
