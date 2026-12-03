import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DecideApproval } from "../src/application/classes/approval/DecideApproval.js";
import { RequestApproval } from "../src/application/classes/approval/RequestApproval.js";
import { PullDocs } from "../src/application/classes/docs/PullDocs.js";
import { ReindexDocs } from "../src/application/classes/docs/ReindexDocs.js";
import { RequestDocs } from "../src/application/classes/docs/RequestDocs.js";
import { SearchDocs } from "../src/application/classes/docs/SearchDocs.js";
import { BrowseCode } from "../src/application/classes/repository/BrowseCode.js";
import { RequestClone } from "../src/application/classes/repository/RequestClone.js";
import { mirrorName } from "../src/application/helpers/repository/mirrorName.js";
import { MarkdownChunker } from "../src/domain/classes/docs/MarkdownChunker.js";
import { FileDocArchive } from "../src/infrastructure/classes/docs/FileDocArchive.js";
import { GitRepoMirror } from "../src/infrastructure/classes/git/GitRepoMirror.js";
import { ExecFileRunner } from "../src/infrastructure/classes/process/ExecFileRunner.js";
import type { PostgresDatabase } from "../src/infrastructure/classes/postgres/PostgresDatabase.js";
import { PostgresApprovalStore } from "../src/infrastructure/classes/postgres/PostgresApprovalStore.js";
import { PostgresDocStore } from "../src/infrastructure/classes/postgres/PostgresDocStore.js";
import { defined, DOTNET_10, FakeCatalog, FakeFetcher, gitRepo, tempDir, testDatabase } from "./helpers.js";

const PAGE = `# Breaking changes in .NET 10

Intro text.

## BinaryFormatter removed

BinaryFormatter is no longer available. Use System.Text.Json instead.

## Default trace context propagator

The default DistributedContextPropagator is now W3C.`;

describe("documentation", () => {
  let approvals: PostgresApprovalStore;
  let docs: PostgresDocStore;
  let catalog: FakeCatalog;
  let root: string;
  let db: PostgresDatabase;

  beforeEach(() => {
    db = testDatabase();
    approvals = new PostgresApprovalStore(db);
    docs = new PostgresDocStore(db);
    catalog = new FakeCatalog([DOTNET_10]);
    root = tempDir();
  });

  afterEach(async () => { await db.close(); });

  const request = () => new RequestDocs(catalog, docs, new RequestApproval(approvals));
  const pull = (fetcher: FakeFetcher) => new PullDocs(catalog, approvals, fetcher, new FileDocArchive(root), docs);

  it("downloads nothing until a human approves, then exactly once", async () => {
    const result = await request().execute("dotnet-10-compat", "migration");
    if (result.kind !== "requested") throw new Error(`expected a request, got ${result.kind}`);
    const fetcher = new FakeFetcher(PAGE);

    await expect(pull(fetcher).execute(result.approval.id)).rejects.toThrow(/pending, not approved/);
    expect(fetcher.calls).toBe(0);

    await new DecideApproval(approvals).approve(result.approval.id, "engineer");
    const pulled = await pull(fetcher).execute(result.approval.id);
    expect(pulled.chunks).toBe(3);
    await expect(pull(fetcher).execute(result.approval.id)).rejects.toThrow(/executed/);
    expect(fetcher.calls).toBe(1);
  });

  it("stores the page read-only", async () => {
    const result = await request().execute("dotnet-10-compat", "migration");
    if (result.kind !== "requested") throw new Error("expected a request");
    await new DecideApproval(approvals).approve(result.approval.id, "engineer");
    const { file } = await pull(new FakeFetcher(PAGE)).execute(result.approval.id);
    expect(file).toBe(path.join(root, "dotnet", "10", "dotnet-10-compat.md"));
    // On Windows only the write bit is honoured; on Linux the file is 0444.
    expect(statSync(file).mode & 0o222).toBe(0);
  });

  it("keeps the approval when the download fails, so it can be retried", async () => {
    const result = await request().execute("dotnet-10-compat", "migration");
    if (result.kind !== "requested") throw new Error("expected a request");
    await new DecideApproval(approvals).approve(result.approval.id, "engineer");
    await expect(pull(new FakeFetcher("", true)).execute(result.approval.id)).rejects.toThrow(/network down/);
    expect((await approvals.get(result.approval.id))?.status).toBe("approved");

    // Asking again reuses the open approval instead of creating a duplicate, and approving again retries.
    const again = await request().execute("dotnet-10-compat", "migration");
    expect(again.kind === "requested" && again.approval.id).toBe(result.approval.id);
    await new DecideApproval(approvals).approve(result.approval.id, "engineer");
    expect((await pull(new FakeFetcher(PAGE)).execute(result.approval.id)).chunks).toBe(3);
  });

  it("reports a page outside the manifest as unknown, so a human decides", async () => {
    expect((await request().execute("cobol-85", "migration")).kind).toBe("unknown");
  });

  it("splits archived pages again with the current rules, and keeps their download time", async () => {
    const archive = new FileDocArchive(root);
    archive.write(DOTNET_10, PAGE);
    await docs.replaceChunks(DOTNET_10, new MarkdownChunker().chunk(DOTNET_10, PAGE), "2026-11-01T00:00:00.000Z");
    const page = defined(archive.read(DOTNET_10), "archived page");
    expect(page.markdown).toBe(PAGE);

    const result = await new ReindexDocs(catalog, archive, docs, new MarkdownChunker(["Default trace context propagator"])).execute();
    expect(result).toEqual({ reindexed: [{ id: "dotnet-10-compat", chunks: 2 }], notArchived: [], failed: [] });
    expect((await docs.chunksOf("dotnet-10-compat")).map((c) => c.heading))
      .toEqual(["Breaking changes in .NET 10", "BinaryFormatter removed"]);
    expect((await db.query("SELECT fetched_at FROM doc_sources WHERE id = $1", ["dotnet-10-compat"]))[0])
      .toEqual({ fetched_at: page.fetchedAt });
  });

  it("reports an indexed page without an archive, and a page that fails, and goes on", async () => {
    const other = { ...DOTNET_10, id: "dotnet-10-other", version: "10b" };
    const archive = new FileDocArchive(root);
    archive.write(other, PAGE);
    await docs.replaceChunks(DOTNET_10, []);
    await docs.replaceChunks(other, []);
    const failing = { chunk: () => { throw new Error("bad page"); } } as unknown as MarkdownChunker;

    expect(await new ReindexDocs(new FakeCatalog([DOTNET_10, other]), archive, docs, failing).execute()).toEqual({
      reindexed: [], notArchived: ["dotnet-10-compat"], failed: [{ id: "dotnet-10-other", error: "bad page" }],
    });
  });

  it("reads an archived page without a header whole", () => {
    mkdirSync(path.join(root, "dotnet", "10"), { recursive: true });
    writeFileSync(path.join(root, "dotnet", "10", "dotnet-10-compat.md"), PAGE);
    expect(new FileDocArchive(root).read(DOTNET_10)?.markdown).toBe(PAGE);
  });

  it("finds the right section and bounds the result", async () => {
    await docs.replaceChunks(DOTNET_10, new MarkdownChunker().chunk(DOTNET_10, PAGE));
    const hits = await new SearchDocs(docs).execute("binaryformatter replacement");
    expect(hits[0]?.heading).toBe("BinaryFormatter removed");
    expect(hits.length).toBeLessThanOrEqual(5);
  });
});

describe("MarkdownChunker", () => {
  it("splits long sections at 60 lines", () => {
    const long = `# Title\n${Array.from({ length: 130 }, (_, i) => `line ${String(i)}`).join("\n")}`;
    const chunks = new MarkdownChunker().chunk(DOTNET_10, long);
    expect(chunks).toHaveLength(3);
    expect(chunks.every((c) => c.content.split("\n").length <= 60)).toBe(true);
    expect(chunks[1]?.heading).toBe("Title (continued)");
  });
});

describe("repositories", () => {
  let root: string;
  let browse: BrowseCode;

  beforeEach(() => {
    root = tempDir();
    gitRepo(root, "shop-api", {
      "src/Orders.cs": "public class OrdersEndpoint\n{\n  // uses BinaryFormatter\n}\n",
      "src/Other.cs": "public class Other {}\n",
    });
    browse = new BrowseCode(new GitRepoMirror(root, new ExecFileRunner()));
  });

  it("finds code by identifier", async () => {
    const hits = await browse.search("shop-api", "BinaryFormatter");
    expect(hits).toEqual([{ path: "src/Orders.cs", line: 3, text: "// uses BinaryFormatter" }]);
  });

  it("reads at most 40 lines", async () => {
    const snippet = await browse.read("shop-api", "src/Orders.cs", 1, 500);
    expect(snippet.split("\n").length).toBeLessThanOrEqual(40);
    expect(snippet).toContain("1: public class OrdersEndpoint");
  });

  it("refuses to read outside the mirror", async () => {
    await expect(browse.read("shop-api", "../../secrets.txt", 1, 5)).rejects.toThrow(/outside/);
  });

  it("refuses a repository that is not mirrored, and says what to ask for", async () => {
    await expect(browse.search("unknown", "x")).rejects.toThrow(/its local folder \(aisdlc repo link <folder>\) or its git URL/);
  });

  it("checks a clone URL before a human is asked", async () => {
    const db = testDatabase();
    const approvals = new PostgresApprovalStore(db);
    const clone = new RequestClone(new FakeCatalog([]), new RequestApproval(approvals));
    try {
      await expect(clone.execute("https://evil.example.com/x.git", "need it")).rejects.toThrow(/allow-list/);
      expect((await clone.execute("https://github.com/checkpt-als/shop-api.git", "need it")).status).toBe("pending");
    } finally {
      await db.close();
    }
  });

  it("names a mirror after the repository", () => {
    expect(mirrorName(new URL("https://github.com/checkpt-als/shop-api.git"))).toBe("shop-api");
  });

  it("checks out a writable copy for evaluation", async () => {
    const mirror = new GitRepoMirror(root, new ExecFileRunner());
    const destination = path.join(tempDir(), "workspace");
    await mirror.checkout("shop-api", destination);
    expect(existsSync(path.join(destination, "src", "Orders.cs"))).toBe(true);
  });
});
