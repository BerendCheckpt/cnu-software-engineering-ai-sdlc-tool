import { readFileSync, writeFileSync, cpSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RequestApproval } from "../src/application/classes/approval/RequestApproval.js";
import { DecideApproval } from "../src/application/classes/approval/DecideApproval.js";
import { FindDocReference } from "../src/application/classes/docs/FindDocReference.js";
import { PullDocs } from "../src/application/classes/docs/PullDocs.js";
import { SearchDocs } from "../src/application/classes/docs/SearchDocs.js";
import { SyncDocumentation } from "../src/application/classes/docs/SyncDocumentation.js";
import { CleanupRun } from "../src/domain/classes/cleanup/CleanupRun.js";
import { DocScopeResolver } from "../src/domain/classes/docs/DocScopeResolver.js";
import { MarkdownChunker } from "../src/domain/classes/docs/MarkdownChunker.js";
import type { Finding } from "../src/domain/interfaces/cleanup/Finding.js";
import type { DocSource } from "../src/domain/interfaces/docs/DocSource.js";
import { FileDocArchive } from "../src/infrastructure/classes/docs/FileDocArchive.js";
import { WorkspaceStackDetector } from "../src/infrastructure/classes/docs/WorkspaceStackDetector.js";
import { YamlSourceCatalog } from "../src/infrastructure/classes/docs/YamlSourceCatalog.js";
import type { PostgresDatabase } from "../src/infrastructure/classes/postgres/PostgresDatabase.js";
import { PostgresApprovalStore } from "../src/infrastructure/classes/postgres/PostgresApprovalStore.js";
import { PostgresDocStore } from "../src/infrastructure/classes/postgres/PostgresDocStore.js";
import { CleanupReportWriter } from "../src/infrastructure/classes/reporting/CleanupReportWriter.js";
import type { ISourceCatalog } from "../src/ports/interfaces/docs/ISourceCatalog.js";
import { defined, DOTNET_10, FakeCatalog, FakeFetcher, tempDir, testDatabase } from "./helpers.js";

const shipped = new YamlSourceCatalog(path.resolve("config", "sources.yaml"));

const source = (id: string): DocSource => defined(shipped.find(id), id);

/** A section of a shipped page, as `doc_chunks` holds it. */
const section = (id: string, heading: string, content: string) =>
  ({ sourceId: id, heading, content, url: `${source(id).url}#${heading.toLowerCase().replaceAll(" ", "-")}` });

/** The four security findings SonarQube and gitleaks reported on cnu-claude-agent-hanuman-harness, a Node repository. */
const HANUMAN: Finding[] = [
  { source: "sonar", rule: "javascript:S5852", category: "security", severity: "MEDIUM", file: "scripts/parse.mjs", line: 12,
    message: "Make sure the regex used here, which is vulnerable to super-linear runtime due to backtracking, cannot lead to denial of service." },
  { source: "sonar", rule: "javascript:S5443", category: "security", severity: "MEDIUM", file: "scripts/run.mjs", line: 4,
    message: "Make sure publicly writable directories are used safely here." },
  { source: "sonar", rule: "javascript:S5332", category: "security", severity: "LOW", file: "scripts/run.mjs", line: 9,
    message: "Using http protocol is insecure. Use https instead." },
  { source: "gitleaks", rule: "curl-auth-header", category: "security", severity: "HIGH", file: "scripts/call.mjs", line: 2,
    message: "Discovered a potential authorization token provided in a curl command header, which could compromise the curl accessed resource." },
];

describe("documentation links in a pull request", () => {
  let db: PostgresDatabase;
  let docs: PostgresDocStore;
  let node: string;

  beforeEach(async () => {
    db = testDatabase();
    docs = new PostgresDocStore(db);
    node = tempDir();
    writeFileSync(path.join(node, "package.json"), JSON.stringify({ name: "hanuman-harness", dependencies: { pg: "^8" } }));
    // The .NET and ASP.NET Core sections the PR of 2026-12 wrongly linked: they share many words with the findings.
    await docs.replaceChunks(source("dotnet-11-libraries"), [section("dotnet-11-libraries", "Regular expression improvements",
      "The regex engine avoids catastrophic backtracking, so a vulnerable pattern no longer has super-linear runtime " +
      "that can lead to denial of service.")]);
    await docs.replaceChunks(source("aspnetcore-11"), [
      section("aspnetcore-11", "JavaScript interop", "Blazor writes to publicly writable directories used safely by JavaScript."),
      section("aspnetcore-11", "HTTP.sys security descriptors", "HTTP.sys refuses the insecure http protocol; use https instead."),
      section("aspnetcore-11", "Authentication metrics", "Metrics for authorization token checks in a request header, a potential compromise."),
    ]);
  });

  afterEach(async () => { await db.close(); });

  const find = (catalog: ISourceCatalog = shipped) => new FindDocReference(docs, catalog, new WorkspaceStackDetector());
  const prBody = (references: Map<string, { heading: string; url: string }>) => {
    const run = CleanupRun.start({ id: "r1", repository: "hanuman", workspace: node, branch: "cleanup/10-12-2026",
      baseBranch: "main", baseline: { gates: [], findings: HANUMAN } });
    return new CleanupReportWriter().report(run, [], references);
  };

  it("the fixture reproduces the old bug: an unscoped search ranks a .NET section first", async () => {
    const [top] = await new SearchDocs(docs).execute(`${defined(HANUMAN[0]).rule} ${defined(HANUMAN[0]).message}`);
    expect(top?.url).toMatch(/^https:\/\/learn\.microsoft\.com\//);
  });

  it("never links a JavaScript finding on a Node repository to .NET documentation", async () => {
    const references = await find().references(node, HANUMAN);
    expect(references.size).toBe(0);
    const body = prBody(references);
    expect(body).not.toContain("learn.microsoft.com");
    const rows = body.split("\n").filter((l) => HANUMAN.some((f) => l.includes(`| ${f.rule} |`)));
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.endsWith("| - |"))).toBe(true);
    expect(body).toContain("No pulled documentation for this repository's languages and frameworks matched");
  });

  it("links the JavaScript section that is about the finding, and nothing for the rest", async () => {
    await docs.replaceChunks(source("javascript-guide"), [
      { sourceId: "javascript-guide", heading: "Regular expressions", url: `${source("javascript-guide").url}#regular_expressions`,
        content: "A regex with nested quantifiers can backtrack for super-linear runtime: a denial of service." },
      { sourceId: "javascript-guide", heading: "Working with objects", url: `${source("javascript-guide").url}#working_with_objects`,
        content: "Objects hold properties; use https URLs in fetch calls." },
    ]);
    const references = await find().references(node, HANUMAN);
    expect([...references.entries()]).toEqual([["javascript:S5852", {
      heading: "Regular expressions",
      url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide#regular_expressions",
    }]]);
    expect(prBody(references)).not.toContain("learn.microsoft.com");
  });

  it("still links .NET documentation to a C# finding in a .NET 11 project", async () => {
    const dotnet = tempDir();
    writeFileSync(path.join(dotnet, "Shop.csproj"), "<Project><PropertyGroup><TargetFramework>net11.0</TargetFramework></PropertyGroup></Project>");
    const regex = { ...defined(HANUMAN[0]), rule: "csharpsquid:S5852", file: "src/Parser.cs" };
    expect((await find().references(dotnet, [regex])).get("csharpsquid:S5852")?.heading).toBe("Regular expression improvements");
    // A .NET 9 project gets no .NET 11 page.
    writeFileSync(path.join(dotnet, "Shop.csproj"), "<Project><PropertyGroup><TargetFramework>net9.0</TargetFramework></PropertyGroup></Project>");
    expect((await find().references(dotnet, [regex])).size).toBe(0);
  });
});

describe("the search index", () => {
  let db: PostgresDatabase;
  let docs: PostgresDocStore;

  beforeEach(async () => {
    db = testDatabase();
    docs = new PostgresDocStore(db);
    for (const [id, framework, version] of [["a", "dotnet", "10"], ["b", "dotnet", "any"], ["c", "angular", "latest"]] as const) {
      await docs.replaceChunks({ id, framework, version, url: `https://learn.microsoft.com/${id}` },
        [{ sourceId: id, heading: "Regex", content: "regex backtracking", url: `https://learn.microsoft.com/${id}#regex` }],
        "2026-12-01T00:00:00.000Z");
    }
  });

  afterEach(async () => { await db.close(); });

  const ids = async (scopes?: { framework: string; versions?: string[] }[]) =>
    (await docs.search(["regex"], 10, scopes)).map((c) => c.sourceId).sort();

  it("searches only the scopes asked for, and nothing for no scope", async () => {
    expect(await ids()).toEqual(["a", "b", "c"]);
    expect(await ids([{ framework: "dotnet" }])).toEqual(["a", "b"]);
    expect(await ids([{ framework: "dotnet", versions: ["11", "any"] }])).toEqual(["b"]);
    expect(await ids([{ framework: "dotnet", versions: ["10"] }, { framework: "angular", versions: ["latest"] }])).toEqual(["a", "c"]);
    expect(await ids([])).toEqual([]);
  });

  it("is searched by framework and version, or by language, and refuses a version on its own", async () => {
    const search = new SearchDocs(docs, new DocScopeResolver(
      { dotnet: { languages: ["csharp"], versionFrom: "dotnet" }, angular: { languages: ["typescript"] } },
      [{ id: "a", framework: "dotnet", version: "10", url: "https://x" }, { id: "c", framework: "angular", version: "latest", url: "https://x" }]));
    const found = async (filter: Parameters<SearchDocs["execute"]>[1]) =>
      (await search.execute("regex", filter)).map((c) => c.sourceId).sort();
    expect(await found({ framework: "DotNet", version: "10" })).toEqual(["a"]);
    expect(await found({ language: "typescript" })).toEqual(["c"]);
    expect(await found({ language: "csharp" })).toEqual(["a", "b"]);
    await expect(search.execute("regex", { version: "10" })).rejects.toThrow(/needs a framework or a language/);
  });

  it("lists its pages and takes one out", async () => {
    expect((await docs.sources()).map((s) => [s.id, s.framework, s.version, s.fetchedAt])).toEqual([
      ["a", "dotnet", "10", "2026-12-01T00:00:00.000Z"], ["b", "dotnet", "any", "2026-12-01T00:00:00.000Z"],
      ["c", "angular", "latest", "2026-12-01T00:00:00.000Z"],
    ]);
    await docs.removeSource("b");
    expect(await docs.hasSource("b")).toBe(false);
    expect(await docs.chunksOf("b")).toEqual([]);
    expect(await ids()).toEqual(["a", "c"]);
  });
});

const PAGE = "# Breaking changes in .NET 10\n\nIntro text.\n\n## BinaryFormatter removed\n\nUse System.Text.Json instead.\n\n" +
  "## Default trace context propagator\n\nThe default propagator is now W3C.";

describe("sync-documentation", () => {
  let db: PostgresDatabase;
  let docs: PostgresDocStore;
  let approvals: PostgresApprovalStore;
  let archive: FileDocArchive;
  let fetcher: FakeFetcher;
  const anchored = new MarkdownChunker([], { "learn.microsoft.com": "hyphen" });

  beforeEach(() => {
    db = testDatabase();
    docs = new PostgresDocStore(db);
    approvals = new PostgresApprovalStore(db);
    archive = new FileDocArchive(tempDir());
    fetcher = new FakeFetcher(PAGE);
  });

  afterEach(async () => { await db.close(); });

  const sync = (catalog: ISourceCatalog, chunker = anchored) => new SyncDocumentation(catalog, docs, archive,
    new RequestApproval(approvals), new PullDocs(catalog, approvals, fetcher, archive, docs, chunker), chunker);

  it("adds section anchors to an archived page in place: no download, no approval", async () => {
    archive.write(DOTNET_10, PAGE, "2026-11-01T00:00:00.000Z");
    await docs.replaceChunks(DOTNET_10, new MarkdownChunker().chunk(DOTNET_10, PAGE));
    const result = await sync(new FakeCatalog([DOTNET_10])).execute();
    expect(result.rechunked).toEqual([{ id: "dotnet-10-compat", chunks: 3 }]);
    expect((await docs.chunksOf("dotnet-10-compat")).map((c) => c.url)).toEqual([
      `${DOTNET_10.url}#breaking-changes-in-net-10`, `${DOTNET_10.url}#binaryformatter-removed`,
      `${DOTNET_10.url}#default-trace-context-propagator`,
    ]);
    expect(fetcher.calls).toBe(0);
    expect(await approvals.open()).toEqual([]);
    expect((await docs.sources())[0]?.fetchedAt).toBe("2026-11-01T00:00:00.000Z");
  });

  it("archives a page only the index holds, from its sections, and never downloads it again", async () => {
    await docs.replaceChunks(DOTNET_10, new MarkdownChunker().chunk(DOTNET_10, PAGE), "2026-10-01T00:00:00.000Z");
    const result = await sync(new FakeCatalog([DOTNET_10])).execute({ all: true });
    expect(result.archivedFromCache).toEqual(["dotnet-10-compat"]);
    expect(result.requested).toEqual([]);
    expect(fetcher.calls).toBe(0);
    const page = defined(archive.read(DOTNET_10), "archived page");
    expect(page.fetchedAt).toBe("2026-10-01T00:00:00.000Z");
    expect(new MarkdownChunker().chunk(DOTNET_10, page.markdown).map((c) => [c.heading, c.content]))
      .toEqual(new MarkdownChunker().chunk(DOTNET_10, PAGE).map((c) => [c.heading, c.content]));
    expect((await docs.chunksOf("dotnet-10-compat"))[1]?.url).toBe(`${DOTNET_10.url}#binaryformatter-removed`);
  });

  it("archives an indexed page that config/sources.yaml no longer lists, then takes it out of the index", async () => {
    const gone = { ...DOTNET_10, id: "dotnet-10-gone" };
    await docs.replaceChunks(gone, new MarkdownChunker().chunk(gone, PAGE));
    const result = await sync(new FakeCatalog([])).execute();
    expect(result.removedFromCache).toEqual(["dotnet-10-gone"]);
    expect(await docs.hasSource("dotnet-10-gone")).toBe(false);
    expect(archive.read(gone)?.markdown).toContain("## BinaryFormatter removed");
  });

  it("changes nothing in a dry run", async () => {
    const gone = { ...DOTNET_10, id: "dotnet-10-gone" };
    await docs.replaceChunks(DOTNET_10, new MarkdownChunker().chunk(DOTNET_10, PAGE));
    await docs.replaceChunks(gone, []);
    const other = { ...DOTNET_10, id: "dotnet-10-other" };
    const result = await sync(new FakeCatalog([DOTNET_10, other])).execute({ all: true, dryRun: true });
    expect(result).toMatchObject({ dryRun: true, archivedFromCache: ["dotnet-10-compat", "dotnet-10-gone"],
      removedFromCache: ["dotnet-10-gone"], missing: ["dotnet-10-other"], requested: [] });
    expect(archive.read(DOTNET_10)).toBeUndefined();
    expect(await docs.hasSource("dotnet-10-gone")).toBe(true);
    expect((await docs.chunksOf("dotnet-10-compat"))[1]?.url).toBe(DOTNET_10.url);
    expect(await approvals.open()).toEqual([]);
  });

  it("only requests a missing page; nothing is downloaded or approved", async () => {
    const result = await sync(new FakeCatalog([DOTNET_10])).execute({ ids: ["dotnet-10-compat", "cobol-85"] });
    expect(result.requested).toHaveLength(1);
    expect(result.unknown).toEqual(["cobol-85"]);
    expect(await approvals.get(defined(result.requested[0]).approvalId)).toMatchObject({ status: "pending", kind: "download" });
    expect(fetcher.calls).toBe(0);
    expect(await docs.hasSource("dotnet-10-compat")).toBe(false);
    // With no selection, a missing page is not even requested: also not as the CLI passes it, with an empty id list.
    expect((await sync(new FakeCatalog([DOTNET_10])).execute()).requested).toEqual([]);
    const other = { ...DOTNET_10, id: "dotnet-10-other" };
    const cli = await sync(new FakeCatalog([DOTNET_10, other])).execute({ ids: [], all: false });
    expect(cli.requested).toEqual([]);
    expect(await approvals.open()).toHaveLength(1);
    expect((await sync(new FakeCatalog([other])).execute({ ids: [], all: false, dryRun: true })).missing).toEqual([]);
  });

  it("downloads a missing page a person already approved, whose download failed before", async () => {
    const first = await sync(new FakeCatalog([DOTNET_10])).execute({ framework: "DotNet" });
    await new DecideApproval(approvals).approve(defined(first.requested[0]).approvalId, "engineer");
    const result = await sync(new FakeCatalog([DOTNET_10])).execute({ framework: "dotnet", version: "10" });
    expect(result.downloaded).toEqual([{ id: "dotnet-10-compat", chunks: 3 }]);
    expect(fetcher.calls).toBe(1);
  });

  it("refuses a page on a host that is not allowed, and goes on with the rest", async () => {
    const evil = { id: "evil", framework: "dotnet", version: "10", url: "https://evil.example.com/page" };
    const result = await sync(new FakeCatalog([evil, DOTNET_10])).execute({ all: true });
    expect(result.failed.map((f) => f.id)).toEqual(["evil"]);
    expect(result.failed[0]?.error).toMatch(/allow-list/);
    expect(result.requested.map((r) => r.id)).toEqual(["dotnet-10-compat"]);
  });

  it("reports a page that fails and goes on", async () => {
    const other = { ...DOTNET_10, id: "dotnet-10-other" };
    archive.write(DOTNET_10, PAGE);
    archive.write(other, PAGE);
    const failing = { chunk: (s: DocSource) => {
      if (s.id === "dotnet-10-compat") throw new Error("bad page");
      return anchored.chunk(s, PAGE);
    } } as unknown as MarkdownChunker;
    const result = await sync(new FakeCatalog([DOTNET_10, other]), failing).execute();
    expect(result.failed).toEqual([{ id: "dotnet-10-compat", error: "bad page" }]);
    expect(result.rechunked).toEqual([{ id: "dotnet-10-other", chunks: 3 }]);
  });

  it("never writes config/sources.yaml", async () => {
    const home = tempDir();
    cpSync(path.resolve("config", "sources.yaml"), path.join(home, "sources.yaml"));
    const before = readFileSync(path.join(home, "sources.yaml"), "utf8");
    const catalog = new YamlSourceCatalog(path.join(home, "sources.yaml"));
    await docs.replaceChunks({ ...DOTNET_10, id: "not-listed" }, []);
    await sync(catalog).execute({ framework: "xunit" });
    await sync(catalog).execute();
    expect(readFileSync(path.join(home, "sources.yaml"), "utf8")).toBe(before);
  });
});
