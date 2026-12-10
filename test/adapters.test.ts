import { cpSync } from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { COMMANDS } from "../src/adapters/constants/cli/COMMANDS.js";
import type { App } from "../src/adapters/types/composition/App.js";
import { appPaths, createApp } from "../src/adapters/composition.js";
import { FileDocArchive } from "../src/infrastructure/classes/docs/FileDocArchive.js";
import type { PostgresDatabase } from "../src/infrastructure/classes/postgres/PostgresDatabase.js";
import { PostgresDocStore } from "../src/infrastructure/classes/postgres/PostgresDocStore.js";
import { FrontDoor } from "../src/adapters/classes/frontdoor/FrontDoor.js";
import { createMcpServer } from "../src/adapters/helpers/mcp/createMcpServer.js";
import { EvaluationResult } from "../src/domain/classes/evaluation/EvaluationResult.js";
import { PullDocs } from "../src/application/classes/docs/PullDocs.js";
import { MarkdownChunker } from "../src/domain/classes/docs/MarkdownChunker.js";
import { dispatch } from "../src/adapters/helpers/cli/dispatch.js";
import { defined, FakeFetcher, gitRepo, tempDir, testDatabase } from "./helpers.js";

interface TextResult { content: { type: string; text: string }[]; isError?: boolean }

describe("adapters", () => {
  let app: App;
  let db: PostgresDatabase;
  let client: Client;

  beforeEach(async () => {
    const home = tempDir();
    cpSync(path.resolve("config"), path.join(home, "config"), { recursive: true });
    gitRepo(path.join(home, "mirrors"), "shop-api", { "src/Orders.cs": "public class OrdersEndpoint {}\n" });
    const passingGate = { kind: "xunit" as const, evaluate: () => Promise.resolve(new EvaluationResult("xunit", true, "3/3 passed")) };
    db = testDatabase();
    app = createApp(appPaths(home), { evaluators: [passingGate], database: db });

    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createMcpServer(app).connect(serverSide);
    client = new Client({ name: "test", version: "1" });
    await client.connect(clientSide);
  });

  afterEach(async () => {
    await client.close();
    await app.close();
  });

  const call = async (name: string, args: Record<string, unknown>) =>
    (await client.callTool({ name, arguments: args })) as TextResult;

  it("offers exactly twelve tools, and none that decides an approval or a proof", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "check_plan", "find_proofs", "find_solutions", "propose_solution", "read_snippet", "request_approval", "revise_solution", "run_evaluations", "run_quality",
      "search_code", "search_docs", "sync_documentation",
    ]);
    // Tool definitions are sent with every request; keep them short.
    expect(tools.every((t) => (t.description ?? "").length <= 120)).toBe(true);
  });

  it("refuses to read outside a mirror", async () => {
    const result = await call("read_snippet", { repository: "shop-api", path: "../../config/sources.yaml", startLine: 1, endLine: 5 });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/outside/);
  });

  it("searches code in a mirror", async () => {
    const result = await call("search_code", { repository: "shop-api", query: "OrdersEndpoint" });
    expect(result.content[0]?.text).toBe("src/Orders.cs:1: public class OrdersEndpoint {}");
  });

  it("lets a model ask for a download but only leaves it pending", async () => {
    const result = await call("request_approval", { kind: "download", target: "dotnet-10-sdk", reason: "need SDK notes" });
    expect(result.content[0]?.text).toMatch(/download dotnet-10-sdk \(pending\)/);
    expect(await app.approvals.pending()).toHaveLength(1);
  });

  it("lets a model sync the docs, but a missing page is only requested, never approved or downloaded", async () => {
    const result = await call("sync_documentation", { ids: ["dotnet-10-sdk"] });
    const approval = defined((await app.approvals.pending())[0], "pending approval");
    expect(result.content[0]?.text).toBe(`dotnet-10-sdk: missing, download requested as approval ${approval.id}; ` +
      `a person runs: aisdlc approve ${approval.id}`);
    expect(approval).toMatchObject({ kind: "download", target: "dotnet-10-sdk", status: "pending" });
    expect(await app.hasDocs("dotnet-10-sdk")).toBe(false);
  });

  it("searches the docs of one language only", async () => {
    const docs = new PostgresDocStore(db);
    for (const id of ["dotnet-11-libraries", "javascript-guide"]) {
      const source = defined(app.sources.find(id), id);
      await docs.replaceChunks(source, [{ sourceId: id, heading: "Regex", content: "regex backtracking", url: source.url }]);
    }
    const found = await call("search_docs", { query: "regex backtracking", language: "javascript" });
    expect(found.content[0]?.text).toContain("[javascript-guide]");
    expect(found.content[0]?.text).not.toContain("learn.microsoft.com");
  });

  it("syncs from the CLI: without a terminal only requests; at a terminal asks once, then approves and downloads", async () => {
    const sync = (ask?: (q: string) => Promise<string>) =>
      dispatch(app, "sync-documentation", { positionals: ["dotnet-10-sdk"], options: {} }, ask);
    expect((await sync()).text).toMatch(/^dotnet-10-sdk: missing, download requested as approval \w+/);
    expect(await app.approvals.pending()).toHaveLength(1);

    const questions: string[] = [];
    const no = await sync((q) => { questions.push(q); return Promise.resolve("n"); });
    expect(no.text).toMatch(/download requested/);
    expect(questions).toEqual(["Approve and download 1 pages from learn.microsoft.com? [y/N] "]);
    expect(await app.approvals.pending()).toHaveLength(1);

    const fetcher = new FakeFetcher("# SDK\n\nIntro.\n\n## Workloads\n\nText.");
    const pullDocs = new PullDocs(app.sources, app.approvals, fetcher, new FileDocArchive(app.paths.docs), new PostgresDocStore(db),
      new MarkdownChunker([], app.sources.anchorStyles()));
    const yes = await dispatch({ ...app, pullDocs }, "sync-documentation",
      { positionals: ["dotnet-10-sdk"], options: { by: "engineer" } }, () => Promise.resolve("y"));
    expect(yes.text).toBe("dotnet-10-sdk: downloaded, 2 sections");
    expect(fetcher.calls).toBe(1);
    expect(await app.approvals.open()).toEqual([]);
  });

  it("tells a model to stop when a doc has no official source", async () => {
    const result = await call("request_approval", { kind: "download", target: "cobol-85", reason: "migration" });
    expect(result.content[0]?.text).toMatch(/no known official source/);
  });

  it("refuses a clone from a host that is not allowed", async () => {
    const result = await call("request_approval", { kind: "clone", target: "https://evil.example.com/x.git", reason: "need it" });
    expect(result.isError).toBe(true);
  });

  it("saves a proposal as a draft that the front door does not suggest", async () => {
    await call("propose_solution", { prompt: "Add an orders endpoint", summary: "Orders endpoint", diff: "" });
    expect((await new FrontDoor(app.lookup).route("Add an orders endpoint")).kind).toBe("model");
  });

  it("evaluates through MCP, and after a human accepts, the front door answers without a model", async () => {
    const proposed = await call("propose_solution", {
      prompt: "Add a minimal API endpoint for Orders", summary: "Orders endpoint", diff: "" });
    const id = defined(/draft solution (\S+)/.exec(defined(proposed.content[0]).text)?.[1], "solution id");

    const evaluated = await call("run_evaluations", { solutionId: id, repository: "shop-api" });
    expect(evaluated.content[0]?.text).toContain("xunit: passed - 3/3 passed");
    expect(evaluated.content[0]?.text).toMatch(/report: .*report\.md/);

    await app.acceptSolution.execute(id); // the human step; not reachable through MCP
    const decision = await new FrontDoor(app.lookup).route("add minimal API endpoint for orders");
    expect(decision.kind).toBe("suggestion");
    if (decision.kind === "suggestion") expect(decision.reply).toContain("xunit: passed");
  });

  it("reindexes downloaded docs from the CLI with the boilerplate headings of config/noise.yaml", async () => {
    const docs = defined(COMMANDS.find((c) => c.name === "docs"), "docs command");
    const reindex = () => docs.run(app, { positionals: ["reindex"], options: {} });
    expect(await reindex()).toBe("No downloaded docs to reindex.");

    const source = defined(app.sources.find("dotnet-10-compat"), "dotnet-10-compat source");
    new FileDocArchive(app.paths.docs).write(source, "## Cryptography\n\nText.\n\n## Feedback\n\nRate this page.");
    await new PostgresDocStore(db).replaceChunks(source, []);
    expect(await reindex()).toBe("dotnet-10-compat: 1 sections");
  });
});
