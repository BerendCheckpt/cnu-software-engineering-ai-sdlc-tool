import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appPaths, createApp } from "../src/adapters/composition.js";
import { dispatch } from "../src/adapters/helpers/cli/dispatch.js";
import { parse } from "../src/adapters/helpers/cli/parse.js";
import type { App } from "../src/adapters/types/composition/App.js";
import { Proof } from "../src/domain/classes/proof/Proof.js";
import { Solution } from "../src/domain/classes/solution/Solution.js";
import type { ProofContent } from "../src/domain/interfaces/proof/ProofContent.js";
import { BrotliCodec } from "../src/infrastructure/classes/encoding/BrotliCodec.js";
import type { PostgresDatabase } from "../src/infrastructure/classes/postgres/PostgresDatabase.js";
import { PostgresSolutionStore } from "../src/infrastructure/classes/postgres/PostgresSolutionStore.js";
import { MarkdownProofReader } from "../src/infrastructure/classes/proof/MarkdownProofReader.js";
import { defined, tempDir, testDatabase } from "./helpers.js";

const CODE = [
  "public sealed class OrderRepository(AppDbContext db) : IOrderRepository",
  "{",
  "    public Task<Order?> FindAsync(OrderId id, CancellationToken ct) =>",
  "        db.Orders.SingleOrDefaultAsync(o => o.Id == id, ct);",
  "}",
].join("\r\n");

const content = (overrides: Partial<ProofContent> = {}): ProofContent => ({
  id: "repository-pattern", kind: "snippet", language: "dotnet", title: "Repository pattern, no SQL in services",
  tags: ["Repository", "data-access"], always: false, body: CODE, ...overrides,
});

const proofFile = (meta: Record<string, string>, body: string) =>
  ["---", ...Object.entries(meta).map(([k, v]) => `${k}: ${v}`), "---", body].join("\n");

describe("BrotliCodec", () => {
  const codec = new BrotliCodec();

  it("round-trips Unicode and CRLF code exactly", () => {
    const text = `${CODE}\r\n// café — naïve ✓ 日本語\r\n`;
    expect(codec.decode(codec.encode(text))).toBe(text);
    expect(codec.decode(codec.encode(""))).toBe("");
  });

  it("stores code smaller than its text", () => {
    const text = Array.from({ length: 40 }, (_, i) => `${CODE} // ${String(i)}`).join("\n");
    expect(codec.encode(text).byteLength).toBeLessThan(Buffer.byteLength(text) / 4);
  });
});

describe("Proof", () => {
  it("keeps one LF form, lower-case sorted tags, and a digest over every reviewed field", () => {
    const crlf = Proof.draft(content(), 1);
    const lf = Proof.draft(content({ body: CODE.replaceAll("\r\n", "\n") }), 1);
    expect(crlf.body).not.toContain("\r");
    expect(crlf.digest).toBe(lf.digest);
    expect(crlf.tags).toEqual(["data-access", "repository"]);
    expect(Proof.draft(content({ title: "Another title" }), 1).digest).not.toBe(crlf.digest);
    expect(Proof.draft(content({ always: true }), 1).digest).not.toBe(crlf.digest);
  });

  it("refuses what a person could not review", () => {
    expect(() => Proof.draft(content({ id: "Not An Id" }), 1)).toThrow(/Not a proof id/);
    expect(() => Proof.draft(content({ body: " \n " }), 1)).toThrow(/has no body/);
    expect(() => Proof.draft(content({ title: "x" }), 1)).toThrow(/needs a title/);
    expect(() => Proof.draft(content({ tags: ["two words"] }), 1)).toThrow(/not one word/);
    expect(() => Proof.draft(content(), 0)).toThrow(/Not a proof version/);
  });

  it("moves draft to approved to superseded, and only a named person decides", () => {
    const proof = Proof.draft(content(), 1);
    expect(() => { proof.supersede(); }).toThrow(/not approved/);
    expect(() => { proof.approve(" "); }).toThrow(/name of the person/);
    proof.approve("engineer");
    expect(() => { proof.approve("engineer"); }).toThrow(/not a draft/);
    expect(() => { proof.deprecate("", "engineer"); }).toThrow(/needs a reason/);
    proof.supersede();
    expect(proof.state).toBe("superseded");
    expect(() => { proof.deprecate("old", "engineer"); }).toThrow(/only an approved or draft/);
  });
});

describe("MarkdownProofReader", () => {
  it("reads front matter and body from every proof file, skipping READMEs, with CRLF and a BOM", () => {
    const folder = tempDir();
    mkdirSync(path.join(folder, "dotnet"));
    writeFileSync(path.join(folder, "README.md"), "# Proofs\n");
    writeFileSync(path.join(folder, "dotnet", "repo.md"), `\u{FEFF}${proofFile(
      { id: "repository-pattern", kind: "Snippet", language: "DOTNET", title: "Repository pattern", tags: "[repository]" },
      CODE).replaceAll("\n", "\r\n")}`);
    writeFileSync(path.join(folder, "steps.md"), proofFile(
      { id: "db-write-per-item", kind: "steps", language: "any", title: "One try/catch per write", always: "true" },
      "1. Wrap each write.\n"));

    const read = new MarkdownProofReader().read(folder);
    expect(read.map((p) => p.id)).toEqual(["repository-pattern", "db-write-per-item"]);
    expect(read[0]).toMatchObject({ kind: "snippet", language: "dotnet", tags: ["repository"], always: false });
    expect(Proof.draft(defined(read[0]), 1).body).toBe(CODE.replaceAll("\r\n", "\n"));
    expect(read[1]).toMatchObject({ kind: "steps", language: "any", always: true, body: "1. Wrap each write.\n" });
  });

  it("names the file that does not parse", () => {
    const folder = tempDir();
    writeFileSync(path.join(folder, "bad.md"), "no front matter\n");
    expect(() => new MarkdownProofReader().read(folder)).toThrow(/Proof file bad\.md: it does not start with front matter/);
    writeFileSync(path.join(folder, "bad.md"), proofFile({ id: "x1", kind: "poem", language: "any", title: "Poem" }, "body"));
    expect(() => new MarkdownProofReader().read(folder)).toThrow(/bad\.md: Not a proof kind: poem/);
    writeFileSync(path.join(folder, "bad.md"), proofFile({ id: "x1", kind: "steps", language: "any", title: "T x", owner: "me" }, "b"));
    expect(() => new MarkdownProofReader().read(folder)).toThrow(/bad\.md/);
    expect(() => new MarkdownProofReader().read(path.join(folder, "missing"))).toThrow(/No proof folder/);
  });

  it("reads every seed proof shipped in knowledge/proofs, each valid", () => {
    const seeds = new MarkdownProofReader().read(path.resolve("knowledge", "proofs"));
    expect(seeds.length).toBeGreaterThanOrEqual(6);
    for (const seed of seeds) expect(() => Proof.draft(seed, 1), seed.id).not.toThrow();
    expect(new Set(seeds.map((s) => s.id)).size).toBe(seeds.length);
    expect(seeds.some((s) => s.always)).toBe(true);
  });
});

describe("proofs in the knowledge store", () => {
  let app: App;
  let db: PostgresDatabase;
  let folder: string;

  beforeEach(() => {
    const home = tempDir();
    cpSync(path.resolve("config"), path.join(home, "config"), { recursive: true });
    db = testDatabase();
    app = createApp(appPaths(home), { database: db });
    folder = path.join(home, "proofs");
    mkdirSync(folder);
  });

  afterEach(async () => { await app.close(); });

  const write = (name: string, meta: Record<string, string>, body: string) => {
    writeFileSync(path.join(folder, name), proofFile(meta, body));
  };
  const REPO = { id: "repository-pattern", kind: "snippet", language: "dotnet", title: "Repository pattern" };
  const STEPS = { id: "db-write-per-item", kind: "steps", language: "any", title: "One try/catch per write" };

  const approve = async (id: string | undefined) => {
    const approval = await app.decideApproval.approve(defined(id, "approval id"), "engineer");
    return app.approveProofs.execute(approval);
  };

  it("stores the body only Brotli-encoded, and finds it by its normalized words", async () => {
    await app.proofs.save(Proof.draft(content(), 1));
    const [row] = await db.query("SELECT body, search::text AS search FROM proofs WHERE id = $1", ["repository-pattern"]);
    const body = defined(row).body as Buffer;
    expect(Buffer.isBuffer(body)).toBe(true);
    expect(body.toString("utf8")).not.toContain("OrderRepository");
    expect(new BrotliCodec().decode(body)).toBe(CODE.replaceAll("\r\n", "\n"));
    const hits = await db.query("SELECT id FROM proofs WHERE search @@ to_tsquery('simple', 'orderreposit:*')");
    expect(hits.map((h) => h.id)).toEqual(["repository-pattern"]);
    expect(defined((await app.proofs.versions("repository-pattern"))[0]).body).toBe(CODE.replaceAll("\r\n", "\n"));
  });

  it("imports a folder as drafts under one approval, and a person's approval puts them in use", async () => {
    write("a.md", REPO, CODE);
    write("b.md", STEPS, "1. Wrap each write.");
    const proposal = await app.importProofs.execute(folder);
    expect(proposal.created).toEqual(["repository-pattern", "db-write-per-item"]);
    expect(proposal.approval?.kind).toBe("proof");
    expect(proposal.approval?.target).toMatch(/^db-write-per-item:v1,repository-pattern:v1@[0-9a-f]{12}$/);
    expect((await app.proofs.list()).map((p) => p.state)).toEqual(["draft", "draft"]);

    const approved = await approve(proposal.approval?.id);
    expect(approved.map((p) => p.id).sort((a, b) => a.localeCompare(b))).toEqual(["db-write-per-item", "repository-pattern"]);
    expect((await app.proofs.list()).map((p) => `${p.id} ${p.state}`)).toEqual(["db-write-per-item approved", "repository-pattern approved"]);
    expect((await app.approvals.get(defined(proposal.approval).id))?.status).toBe("executed");

    const again = await app.importProofs.execute(folder);
    expect(again.unchanged).toEqual(["repository-pattern", "db-write-per-item"]);
    expect(again.approval).toBeUndefined();
  });

  it("keeps the approved version in use until a changed version is approved, then supersedes it", async () => {
    write("a.md", REPO, CODE);
    await approve((await app.importProofs.execute(folder)).approval?.id);

    write("a.md", REPO, `${CODE}\n// v2`);
    const change = await app.importProofs.execute(folder);
    expect(change.changed).toEqual(["repository-pattern"]);
    expect((await app.proofs.versions("repository-pattern")).map((p) => `v${String(p.version)} ${p.state}`)).toEqual(["v1 approved", "v2 draft"]);

    // The same content again asks the same open approval, not a second one.
    expect((await app.importProofs.execute(folder)).approval?.id).toBe(change.approval?.id);

    await approve(change.approval?.id);
    expect((await app.proofs.versions("repository-pattern")).map((p) => `v${String(p.version)} ${p.state}`)).toEqual(["v1 superseded", "v2 approved"]);
    expect((await app.proofs.list()).map((p) => p.version)).toEqual([2]);
  });

  it("refuses an approval whose drafts changed after it was requested", async () => {
    write("a.md", REPO, CODE);
    const first = await app.importProofs.execute(folder);
    write("a.md", REPO, `${CODE}\n// edited after review`);
    const second = await app.importProofs.execute(folder);
    expect(second.approval?.id).not.toBe(first.approval?.id);
    expect((await app.proofs.versions("repository-pattern")).map((p) => p.version)).toEqual([1]);

    await expect(approve(first.approval?.id)).rejects.toThrow(/changed after they were reviewed/);
    expect(defined((await app.proofs.versions("repository-pattern"))[0]).state).toBe("draft");
    await approve(second.approval?.id);
    expect(defined((await app.proofs.versions("repository-pattern"))[0]).body).toContain("edited after review");
  });

  it("retires a deprecated id: approved and waiting versions, and no new content under it", async () => {
    write("a.md", REPO, CODE);
    await approve((await app.importProofs.execute(folder)).approval?.id);
    write("a.md", REPO, `${CODE}\n// v2`);
    await app.importProofs.execute(folder);

    const retired = await app.deprecateProof.execute("repository-pattern", "replaced by the unit-of-work proof", "engineer");
    expect(retired.map((p) => `v${String(p.version)} ${p.state}`)).toEqual(["v1 deprecated", "v2 deprecated"]);
    await expect(app.importProofs.execute(folder)).rejects.toThrow(/deprecated; give the new proof another id/);
    await expect(app.deprecateProof.execute("repository-pattern", "again", "engineer")).rejects.toThrow(/No approved or draft proof/);
  });

  it("crystallizes the change of an accepted solution only", async () => {
    const solutions = new PostgresSolutionStore(db);
    const draft = Solution.propose("add an order repository", "Order repository", CODE);
    await solutions.save(draft);
    const details = { id: "order-repository", title: "Order repository", language: "dotnet" as const, kind: "snippet" as const, tags: ["ef"] };
    await expect(app.crystallizeProof.execute(draft.id, details)).rejects.toThrow(/only an accepted one can become a proof/);

    draft.moveTo("evaluated");
    draft.moveTo("accepted");
    await solutions.save(draft);
    const proposal = await app.crystallizeProof.execute(draft.id, details);
    expect(proposal.created).toEqual(["order-repository"]);
    const [proof] = await app.proofs.versions("order-repository");
    expect(proof?.toProps()).toMatchObject({ sourceSolutionId: draft.id, state: "draft", always: false });
    expect(proof?.body).toBe(CODE.replaceAll("\r\n", "\n"));
  });

  it("lists, shows and imports through the CLI, and deprecating needs a person at a terminal", async () => {
    write("a.md", REPO, CODE);
    const run = async (argv: string[], ask?: (q: string) => Promise<string>) => {
      const { command, args } = parse(argv);
      return dispatch(app, defined(command, "command"), args, ask);
    };
    const imported = await run(["proof", "import", folder]);
    expect(imported.text).toMatch(/new: repository-pattern\napproval [0-9a-f]{12} \(pending\) covers 1 draft/);
    expect((await run(["proof", "list"])).text).toBe("repository-pattern v1 draft snippet dotnet: Repository pattern");
    expect((await run(["proof", "show", "repository-pattern"])).text).toContain("OrderRepository");
    await expect(run(["proof", "show", "nothing"])).rejects.toThrow(/No proof nothing/);

    const id = defined(/approval ([0-9a-f]{12})/.exec(imported.text)?.[1]);
    expect((await run(["approve", id], () => Promise.resolve("y"))).text).toContain("Approved repository-pattern v1.");

    const deprecate = ["proof", "deprecate", "repository-pattern", "--reason", "superseded by guidance"];
    await expect(run(deprecate)).rejects.toThrow(/^proof deprecate needs a person at an interactive terminal/);
    let asked = "";
    await expect(run(deprecate, (q) => { asked = q; return Promise.resolve("n"); })).rejects.toThrow(/Nothing was changed/);
    expect(asked).toBe("proof deprecate repository-pattern: superseded by guidance? [y/N] ");
    expect((await run(deprecate, () => Promise.resolve("y"))).text).toContain("repository-pattern v1 deprecated");
  });
});
