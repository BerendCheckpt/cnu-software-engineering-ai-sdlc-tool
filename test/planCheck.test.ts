import { cpSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FrontDoor } from "../src/adapters/classes/frontdoor/FrontDoor.js";
import { appPaths, createApp } from "../src/adapters/composition.js";
import { dispatch } from "../src/adapters/helpers/cli/dispatch.js";
import { createMcpServer } from "../src/adapters/helpers/mcp/createMcpServer.js";
import { parse } from "../src/adapters/helpers/cli/parse.js";
import type { App } from "../src/adapters/types/composition/App.js";
import { TextNormalizer } from "../src/domain/classes/knowledge/TextNormalizer.js";
import { PlanParser } from "../src/domain/classes/plan/PlanParser.js";
import { Proof } from "../src/domain/classes/proof/Proof.js";
import { ProofMatcher } from "../src/domain/classes/proof/ProofMatcher.js";
import { PROOF_THRESHOLDS } from "../src/domain/constants/proof/PROOF_THRESHOLDS.js";
import { BrotliCodec } from "../src/infrastructure/classes/encoding/BrotliCodec.js";
import type { PostgresDatabase } from "../src/infrastructure/classes/postgres/PostgresDatabase.js";
import { PostgresProofStore } from "../src/infrastructure/classes/postgres/PostgresProofStore.js";
import { defined, tempDir, testDatabase } from "./helpers.js";

describe("PlanParser", () => {
  const parser = new PlanParser();

  it("takes the top-level numbered items, with their indented details, and leaves code out", () => {
    const plan = [
      "# Plan", "", "Context that is not a step.", "",
      "1. Add an **order repository** over EF Core", "   - one method per query", "   - `order_id` stays the key",
      "2) Write an xUnit test", "```csharp", "1. not a step", "```", "3. Wire it in `Program.cs`",
      "", "Notes after the list.",
    ].join("\r\n");
    expect(parser.steps(plan)).toEqual([
      { number: 1, text: "Add an order repository over EF Core - one method per query - order_id stays the key" },
      { number: 2, text: "Write an xUnit test" },
      { number: 3, text: "Wire it in Program.cs" },
    ]);
  });

  it("falls back to bullets, then to headings, and bounds a long plan", () => {
    expect(parser.steps("- first\n- second\n").map((s) => s.text)).toEqual(["first", "second"]);
    expect(parser.steps("# Title\n## Store orders\ntext\n### Test it\n").map((s) => s.text)).toEqual(["Store orders", "Test it"]);
    expect(parser.steps("Just prose.")).toEqual([]);
    const long = Array.from({ length: 80 }, (_, i) => `${String(i + 1)}. step ${"x".repeat(600)}`).join("\n");
    const steps = parser.steps(long);
    expect(steps).toHaveLength(50);
    expect(defined(steps[0]).text.length).toBe(500);
  });
});

describe("ProofMatcher", () => {
  const normalizer = new TextNormalizer();
  const matcher = new ProofMatcher(normalizer, PROOF_THRESHOLDS);
  const proof = (id: string, title: string, body: string) =>
    Proof.draft({ id, kind: "snippet", language: "dotnet", title, tags: [], always: false, body }, 1);
  const corpus = { documents: 10, averageLength: 20, documentFrequency: new Map([["repository", 2], ["xunit", 1], ["test", 3]]) };

  it("matches a step to the one proof clearly about it", () => {
    const ranked = matcher.rank("write an xunit test", [proof("xunit", "xUnit test class", "[Fact] public void Test() {}"),
      proof("repo", "Repository over EF Core", "class OrderRepository {}")], corpus);
    expect(ranked.map((r) => r.proof.id)).toEqual(["xunit"]);
    expect(matcher.confident(ranked)?.proof.id).toBe("xunit");
  });

  it("calls a step a gap when the best proof is not about it, or not clearly ahead", () => {
    const repo = proof("repo", "Repository", "class OrderRepository {}");
    const weak = matcher.rank("add a repository with caching, retries and metrics", [repo], corpus);
    expect(defined(weak[0]).coverage).toBeLessThan(0.5);
    expect(matcher.confident(weak)).toBeUndefined();

    const tie = matcher.rank("order repository", [repo, proof("repo2", "Repository", "class OrderRepository {}")], corpus);
    expect(tie).toHaveLength(2);
    expect(matcher.confident(tie)).toBeUndefined();
    expect(matcher.relevant(tie)).toHaveLength(2);
    expect(matcher.rank("the and of", [repo], corpus)).toEqual([]);
  });
});

describe("checking a plan against approved proofs", () => {
  let app: App;
  let db: PostgresDatabase;
  let home: string;

  beforeAll(async () => {
    home = tempDir();
    cpSync(path.resolve("config"), path.join(home, "config"), { recursive: true });
    db = testDatabase();
    app = createApp(appPaths(home), { database: db });
    const seeds = await app.importProofs.execute(path.resolve("knowledge", "proofs"));
    await app.approveProofs.execute(await app.decideApproval.approve(defined(seeds.approval?.id), "engineer"));
    // A draft is never offered: only what a person approved.
    await app.proofs.save(Proof.draft({ id: "kubernetes-deploy", kind: "steps", language: "any", title: "Deploy to Kubernetes",
      tags: [], always: false, body: "1. kubectl apply the deployment" }, 1));
  });

  afterAll(async () => { await app.close(); });

  const PLAN = [
    "1. Add an order repository over EF Core",
    "2. Write an xUnit test for placing an order",
    "3. Deploy the service to Kubernetes",
  ].join("\n");

  it("gives each step its proof or a gap, with the language's mandatory checklists", async () => {
    const report = await app.checkPlan.execute(PLAN, "dotnet");
    expect(report.checklist.map((p) => p.id)).toEqual(["case-insensitive-identifiers", "data-access-through-repositories",
      "one-error-handler-per-write"]);
    expect(report.steps.map((s) => s.match?.proof.id ?? "GAP")).toEqual(["repository-ef-core", "xunit-test", "GAP"]);
    await expect(app.checkPlan.execute("no steps here", "dotnet")).rejects.toThrow(/no steps/);
  });

  it("keeps to the plan's language and `any`", async () => {
    const report = await app.checkPlan.execute("1. Write a Vitest test for placing an order", "typescript");
    expect(report.steps[0]?.match?.proof.id).toBe("vitest-test");
    const python = await app.findProofs.execute("write a test", "python");
    expect(python.map((r) => r.proof.language).every((l) => l === "python" || l === "any")).toBe(true);
  });

  it("stores each proof's length for bm25, and finds proofs for a task", async () => {
    const [row] = await db.query("SELECT term_count FROM proofs WHERE id = 'xunit-test'");
    expect(Number(defined(row).term_count)).toBeGreaterThan(10);
    expect((await app.findProofs.execute("repository over EF Core", "dotnet"))[0]?.proof.id).toBe("repository-ef-core");
    expect(await app.findProofs.execute("the and of")).toEqual([]);
  });

  it("works out the length of proofs saved before lengths were stored", async () => {
    await db.query("UPDATE proofs SET term_count = NULL WHERE id = 'xunit-test'");
    const store = new PostgresProofStore(db, new BrotliCodec());
    expect((await store.statistics(["xunit"], ["dotnet", "any"])).documentFrequency.get("xunit")).toBe(1);
    const [row] = await db.query("SELECT term_count FROM proofs WHERE id = 'xunit-test'");
    expect(Number(defined(row).term_count)).toBeGreaterThan(10);
  });

  it("names the approved proofs about a task in a model session's brief", async () => {
    const decision = await new FrontDoor(app.lookup, app.findProofs).route("Write an xUnit test for the order repository");
    expect(decision.kind).toBe("model");
    if (decision.kind === "model") expect(decision.brief).toContain("- xunit-test: xUnit test class");
  });

  it("answers through the CLI with exit code 1 while a step is a gap, and through MCP with bounded text", async () => {
    const file = path.join(home, "plan.md");
    writeFileSync(file, PLAN);
    const { command, args } = parse(["plan", "check", file, "--language", "DOTNET"]);
    const result = await dispatch(app, defined(command), args, undefined);
    expect(result.exitCode).toBe(1);
    expect(result.text).toContain("Steps: 2 with a proof, 1 gap(s).");
    expect(result.text).toContain("3. Deploy the service to Kubernetes\n   GAP: no proof fits. Ask the engineer one question");
    expect(result.text).toContain("## repository-ef-core v1 (snippet, dotnet)");

    const found = parse(["proof", "find", "xunit test"]);
    expect((await dispatch(app, defined(found.command), found.args, undefined)).text).toMatch(/^## xunit-test v1/);

    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createMcpServer(app).connect(serverSide);
    const client = new Client({ name: "test", version: "1" });
    await client.connect(clientSide);
    try {
      const checked = await client.callTool({ name: "check_plan", arguments: { plan: PLAN, language: "dotnet" } });
      const text = (checked.content as { text: string }[])[0]?.text ?? "";
      expect(text).toContain("use proof xunit-test v1");
      expect(text.split("\n").length).toBeLessThan(5 * 62 + 30);
      const nothing = await client.callTool({ name: "find_proofs", arguments: { query: "quantum entanglement" } });
      expect((nothing.content as { text: string }[])[0]?.text).toMatch(/No approved proof fits/);
    } finally {
      await client.close();
    }
  });
});
