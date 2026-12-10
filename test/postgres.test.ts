import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, inject, it } from "vitest";
import { MigrateKnowledgeStore } from "../src/application/classes/database/MigrateKnowledgeStore.js";
import { StartDatabase } from "../src/application/classes/database/StartDatabase.js";
import { Solution } from "../src/domain/classes/solution/Solution.js";
import { EnvFileSettings } from "../src/infrastructure/classes/config/EnvFileSettings.js";
import { appPaths, createApp } from "../src/adapters/composition.js";
import { dispatch } from "../src/adapters/helpers/cli/dispatch.js";
import { parse } from "../src/adapters/helpers/cli/parse.js";
import { DockerPostgresServer } from "../src/infrastructure/classes/postgres/DockerPostgresServer.js";
import { PostgresApprovalStore } from "../src/infrastructure/classes/postgres/PostgresApprovalStore.js";
import { PostgresDatabase } from "../src/infrastructure/classes/postgres/PostgresDatabase.js";
import { ExecFileRunner } from "../src/infrastructure/classes/process/ExecFileRunner.js";
import { PostgresDocStore } from "../src/infrastructure/classes/postgres/PostgresDocStore.js";
import { PostgresLinkedRepositoryStore } from "../src/infrastructure/classes/postgres/PostgresLinkedRepositoryStore.js";
import { PostgresSolutionStore } from "../src/infrastructure/classes/postgres/PostgresSolutionStore.js";
import { SqliteKnowledgeCopier } from "../src/infrastructure/classes/postgres/SqliteKnowledgeCopier.js";
import { tsqueryAnyOf } from "../src/infrastructure/helpers/postgres/tsqueryAnyOf.js";
import type { IDatabaseServer } from "../src/ports/interfaces/database/IDatabaseServer.js";
import { freePort } from "./freePort.js";
import { DOTNET_10, defined, tempDir, testDatabase } from "./helpers.js";

/** The SQLite schema as it was before ADR 0016, for the copy test. */
const OLD_SCHEMA = `
CREATE TABLE solutions (id TEXT PRIMARY KEY, prompt TEXT NOT NULL, summary TEXT NOT NULL, diff TEXT NOT NULL,
  state TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE prompts (id INTEGER PRIMARY KEY, solution_id TEXT NOT NULL, hash TEXT NOT NULL, normalized TEXT NOT NULL);
CREATE TABLE evaluations (solution_id TEXT NOT NULL, kind TEXT NOT NULL, passed INTEGER NOT NULL, digest TEXT NOT NULL,
  report_path TEXT, created_at TEXT NOT NULL);
CREATE TABLE linked_repositories (name TEXT PRIMARY KEY COLLATE NOCASE, path TEXT NOT NULL, linked_at TEXT NOT NULL);
CREATE TABLE cleanup_runs (id TEXT PRIMARY KEY, state TEXT NOT NULL, data TEXT NOT NULL);
CREATE TABLE applications (solution_id TEXT NOT NULL, repository TEXT NOT NULL, commit_sha TEXT NOT NULL,
  files TEXT NOT NULL, pull_request_url TEXT);
CREATE TABLE feedback (solution_id TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE plan_items (plan TEXT NOT NULL, solution_id TEXT NOT NULL, PRIMARY KEY (plan, solution_id));
CREATE TABLE approvals (id TEXT PRIMARY KEY, kind TEXT NOT NULL, target TEXT NOT NULL, reason TEXT NOT NULL,
  status TEXT NOT NULL, requested_at TEXT NOT NULL, decided_by TEXT, decided_at TEXT);
CREATE TABLE doc_sources (id TEXT PRIMARY KEY, framework TEXT NOT NULL, version TEXT NOT NULL, url TEXT NOT NULL,
  fetched_at TEXT NOT NULL);
CREATE VIRTUAL TABLE doc_chunks USING fts5(
  source_id UNINDEXED, framework UNINDEXED, version UNINDEXED, heading, content, url UNINDEXED);
CREATE TABLE cleanup_batches (run_id TEXT NOT NULL, number INTEGER NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (run_id, number));
CREATE TABLE fix_loops (subject TEXT PRIMARY KEY, state TEXT NOT NULL, data TEXT NOT NULL);
`;

/** One row in every other table of the old file. */
const OLD_ROWS = `
INSERT INTO applications VALUES ('s1', 'shop', 'abc123', '["src/a.ts"]', NULL);
INSERT INTO feedback VALUES ('s1', 'too broad', '2026-12-01T00:00:00.000Z');
INSERT INTO plan_items VALUES ('sprint', 's1');
INSERT INTO approvals VALUES ('a1', 'download', 'dotnet-10-compat', 'docs', 'approved', '2026-12-01T00:00:00.000Z',
  'engineer', '2026-12-01T00:01:00.000Z');
INSERT INTO doc_sources VALUES ('dotnet-10-compat', 'dotnet', '10', 'https://learn.microsoft.com/x', '2026-12-01');
INSERT INTO doc_chunks VALUES ('dotnet-10-compat', 'dotnet', '10', 'Nullable', 'details', 'https://learn.microsoft.com/x');
INSERT INTO cleanup_batches VALUES ('r1', 1, 'open', '{"runId":"r1","number":1}');
INSERT INTO fix_loops VALUES ('solution:s1', 'open', '{"subject":"solution:s1"}');
`;

function solution(id: string, prompt: string): Solution {
  return Solution.restore({ id, prompt, summary: "s", diff: "d", state: "accepted", createdAt: "2026-12-03T10:00:00.000Z" });
}

describe("PostgreSQL knowledge store (ADR 0016)", () => {
  it("quotes every term as a prefix lexeme, so a term is never query syntax", () => {
    expect(tsqueryAnyOf(["repo", "it's", "a\\b", "repo", ""])).toBe("'repo':* | 'it''s':* | 'a\\\\b':*");
    expect(tsqueryAnyOf([])).toBeUndefined();
  });

  it("finds indexed prompts by prefix and ignores a duplicate index", async () => {
    const store = new PostgresSolutionStore(testDatabase());
    await store.save(solution("s1", "add a repository class"));
    await store.indexPrompt("s1", "add a repository class");
    await store.indexPrompt("s1", "add a repository class");
    const hits = await store.searchPrompts(["reposit"], 5);
    expect(hits.map((h) => h.solutionId)).toEqual(["s1"]);
    expect(defined(hits[0]).relevance).toBeGreaterThan(0);
    expect(await store.searchPrompts(["'); DROP TABLE prompts; --"], 5)).toEqual([]);
  });

  it("ranks a heading match above a content match and filters by framework", async () => {
    const docs = new PostgresDocStore(testDatabase());
    await docs.replaceChunks(DOTNET_10, [
      { sourceId: DOTNET_10.id, heading: "Intro", content: "mentions nullable once", url: DOTNET_10.url },
      { sourceId: DOTNET_10.id, heading: "Nullable references", content: "details", url: DOTNET_10.url },
    ]);
    expect((await docs.search(["nullable"], 5)).map((c) => c.heading)).toEqual(["Nullable references", "Intro"]);
    expect(await docs.search(["nullable"], 5, [{ framework: "angular" }])).toEqual([]);
    expect(await docs.hasSource(DOTNET_10.id)).toBe(true);
  });

  it("matches linked repository names without case and keeps one per name", async () => {
    const repos = new PostgresLinkedRepositoryStore(testDatabase());
    await repos.save({ name: "Shop", path: "C:\\src\\shop", linkedAt: "2026-12-03T10:00:00.000Z" });
    await expect(repos.save({ name: "SHOP", path: "C:\\other", linkedAt: "2026-12-03T10:00:00.000Z" })).rejects.toThrow();
    expect((await repos.get("shop"))?.path).toBe("C:\\src\\shop");
    expect(await repos.remove("sHoP")).toBe(true);
    expect(await repos.all()).toEqual([]);
  });

  it("says how to start the store when no connection URL is set", async () => {
    await expect(new PostgresDatabase(undefined).query("SELECT 1")).rejects.toThrow(/aisdlc db up/);
    expect(() => new PostgresDatabase("postgresql://x@127.0.0.1/x", "bad-name; DROP")).toThrow(/schema name/);
  });

  it("copies the SQLite file into an empty store, row by row, and leaves the file unchanged", async () => {
    const file = path.join(tempDir(), "knowledge.db");
    const sqlite = new DatabaseSync(file);
    sqlite.exec(OLD_SCHEMA);
    sqlite.exec(`INSERT INTO solutions VALUES ('s1', 'add a repository', 's', 'd', 'accepted', '2026-12-01T00:00:00.000Z');
      INSERT INTO prompts (solution_id, hash, normalized) VALUES ('s1', 'h1', 'add repository');
      INSERT INTO prompts (solution_id, hash, normalized) VALUES ('missing', 'h2', 'orphan');
      INSERT INTO evaluations VALUES ('s1', 'vitest', 1, 'ok', NULL, '2026-12-01T00:00:00.000Z');
      INSERT INTO linked_repositories VALUES ('Shop', 'C:\\src\\shop', '2026-12-01T00:00:00.000Z');
      INSERT INTO cleanup_runs VALUES ('r1', 'open', '{"id":"r1"}');`);
    sqlite.exec(OLD_ROWS);
    sqlite.close();
    const before = readFileSync(file);

    const db = testDatabase();
    const report = await new MigrateKnowledgeStore(new SqliteKnowledgeCopier(file, db)).execute();

    const prompts = defined(report.find((t) => t.table === "prompts"));
    expect(prompts).toMatchObject({ copied: 1, failed: 1 });
    expect(defined(prompts.errors[0])).toMatch(/foreign key/);
    for (const table of ["applications", "feedback", "plan_items", "approvals", "doc_sources", "doc_chunks",
      "cleanup_runs", "cleanup_batches", "fix_loops", "linked_repositories"]) {
      expect(report.find((t) => t.table === table), table).toMatchObject({ copied: 1, failed: 0 });
    }
    const store = new PostgresSolutionStore(db);
    expect((await store.searchPrompts(["repos"], 5)).map((h) => h.solutionId)).toEqual(["s1"]);
    expect((await store.evaluations("s1")).map((e) => e.passed)).toEqual([true]);
    expect((await store.applications("s1")).map((a) => a.files)).toEqual([["src/a.ts"]]);
    expect((await store.plan("sprint")).map((s) => s.id)).toEqual(["s1"]);
    expect((await new PostgresApprovalStore(db).get("a1"))?.toProps().decidedBy).toBe("engineer");
    expect((await new PostgresDocStore(db).search(["nullable"], 5)).map((c) => c.heading)).toEqual(["Nullable"]);
    expect(readFileSync(file).equals(before)).toBe(true);

    await expect(new SqliteKnowledgeCopier(file, db).copy()).rejects.toThrow(/already has data/);
    await expect(new SqliteKnowledgeCopier(path.join(tempDir(), "none.db"), db).copy()).rejects.toThrow(/no SQLite/);
  });

  it("makes a password and saves the URL only the first time, and never returns it", async () => {
    const started: string[] = [];
    const server: IDatabaseServer = {
      start: (url) => { started.push(url); return Promise.resolve(); },
      stop: () => Promise.resolve(),
    };
    const file = path.join(tempDir(), ".env");
    writeFileSync(file, "# settings\r\nSONAR_TOKEN=x\r\n");
    const start = new StartDatabase(server, new EnvFileSettings(file));

    expect(await start.execute(undefined)).toEqual({ created: true, port: "5440" });
    const saved = readFileSync(file, "utf8");
    expect(saved).toMatch(/^# settings\r\nSONAR_TOKEN=x\r\nAISDLC_DATABASE_URL=postgresql:\/\/aisdlc:[\w-]{32}@127\.0\.0\.1:5440\/aisdlc\r\n$/);
    expect(started).toHaveLength(1);

    const again = defined(started[0]);
    expect(await start.execute(again)).toEqual({ created: false, port: "5440" });
    expect(readFileSync(file, "utf8")).toBe(saved);
    await expect(start.execute(again, "5441")).rejects.toThrow(/only applies the first time/);
  });

  it("saves nothing when the server does not start, and checks --port", async () => {
    const file = path.join(tempDir(), ".env");
    const failing: IDatabaseServer = { start: () => Promise.reject(new Error("port in use")), stop: () => Promise.resolve() };
    await expect(new StartDatabase(failing, new EnvFileSettings(file)).execute(undefined, "5441")).rejects.toThrow(/port in use/);
    expect(existsSync(file)).toBe(false);
    const idle: IDatabaseServer = { start: () => Promise.resolve(), stop: () => Promise.resolve() };
    const start = new StartDatabase(idle, new EnvFileSettings(file));
    await expect(start.execute(undefined, "80")).rejects.toThrow(/1024 to 65535/);
    await expect(start.execute(undefined, "abc")).rejects.toThrow(/1024 to 65535/);
    expect(await start.execute(undefined, "5441")).toEqual({ created: true, port: "5441" });
  });

  it("replaces an existing setting and refuses names and values it cannot write safely", () => {
    const file = path.join(tempDir(), ".env");
    const settings = new EnvFileSettings(file);
    settings.set("AISDLC_DATABASE_URL", "one");
    settings.set("AISDLC_DATABASE_URL", "two");
    expect(readFileSync(file, "utf8")).toBe("AISDLC_DATABASE_URL=two\n");
    expect(() => { settings.set("bad name", "x"); }).toThrow();
    expect(() => { settings.set("OK", "a\nB=c"); }).toThrow();
  });

  it("rolls a failed chunk replacement back, so the old chunks stay", async () => {
    const docs = new PostgresDocStore(testDatabase());
    const chunk = { sourceId: DOTNET_10.id, heading: "Kept", content: "old", url: DOTNET_10.url };
    await docs.replaceChunks(DOTNET_10, [chunk]);
    const broken = { ...chunk, heading: null as unknown as string };
    await expect(docs.replaceChunks(DOTNET_10, [chunk, broken])).rejects.toThrow(/null value/);
    expect((await docs.chunksOf(DOTNET_10.id)).map((c) => c.heading)).toEqual(["Kept"]);
  });
});

describe("the db command", () => {
  function appWith(server: IDatabaseServer, database = testDatabase()) {
    const home = tempDir();
    cpSync(path.resolve("config"), path.join(home, "config"), { recursive: true });
    return createApp(appPaths(home), { database, databaseServer: server });
  }

  const run = async (app: ReturnType<typeof createApp>, argv: string[]) => {
    const { command, args } = parse(argv);
    return (await dispatch(app, defined(command, "command"), args, undefined)).text;
  };

  it("starts the store and never prints the connection URL", async () => {
    const started: string[] = [];
    const app = appWith({ start: (url) => { started.push(url); return Promise.resolve(); }, stop: () => Promise.resolve() });
    const saved = process.env.AISDLC_DATABASE_URL;
    delete process.env.AISDLC_DATABASE_URL;
    try {
      const text = await run(app, ["db", "up"]);
      expect(text).toMatch(/Started PostgreSQL 19 on 127\.0\.0\.1:5440/);
      expect(text).not.toContain(new URL(defined(started[0])).password);
      process.env.AISDLC_DATABASE_URL = defined(started[0]);
      expect(await run(app, ["db", "up"])).toBe("PostgreSQL 19 is running on 127.0.0.1:5440.");
      await expect(run(app, ["db", "down"])).rejects.toThrow(/Use: db up/);
    } finally {
      if (saved === undefined) delete process.env.AISDLC_DATABASE_URL;
      else process.env.AISDLC_DATABASE_URL = saved;
      await app.close();
    }
  });

  it("copies the SQLite file once, reports per table, and says which rows were not copied", async () => {
    const idle: IDatabaseServer = { start: () => Promise.resolve(), stop: () => Promise.resolve() };
    const withKnowledge = (rows: string) => {
      const app = appWith(idle);
      mkdirSync(path.dirname(app.paths.database), { recursive: true });
      const sqlite = new DatabaseSync(app.paths.database);
      sqlite.exec(OLD_SCHEMA);
      sqlite.exec(`INSERT INTO solutions VALUES ('s1', 'p', 's', 'd', 'accepted', '2026-12-01T00:00:00.000Z');${rows}`);
      sqlite.close();
      return app;
    };

    const clean = withKnowledge("");
    try {
      const text = await run(clean, ["db", "migrate-from-sqlite"]);
      expect(text).toContain("solutions: 1 copied");
      expect(text).toMatch(/Done\. .*knowledge\.db is unchanged/);
      await expect(run(clean, ["db", "migrate-from-sqlite"])).rejects.toThrow(/already has data/);
    } finally {
      await clean.close();
    }

    const orphan = withKnowledge("INSERT INTO prompts (solution_id, hash, normalized) VALUES ('missing', 'h', 'x');");
    try {
      const text = await run(orphan, ["db", "migrate-from-sqlite"]);
      expect(text).toMatch(/prompts: 0 copied, 1 failed \(.*foreign key/);
      expect(text).toMatch(/1 rows were not copied; .*knowledge\.db is unchanged\./);
    } finally {
      await orphan.close();
    }
  });
});

describe("DockerPostgresServer", () => {
  const url = inject("databaseUrl");
  const container = inject("databaseContainer");
  const host = new ExecFileRunner();

  it("reuses a running container and waits until it answers", async () => {
    await expect(new DockerPostgresServer(host, container, undefined).start(url)).resolves.toBeUndefined();
  });

  it("only starts a server on this machine", async () => {
    await expect(new DockerPostgresServer(host, container, undefined).start("postgresql://u:p@db.example.com/x"))
      .rejects.toThrow(/only starts a local PostgreSQL server/);
  });

  it("removes a container that could not start, so the next attempt starts clean", async () => {
    const name = `${container}-busy`;
    await expect(new DockerPostgresServer(host, name, undefined).start(url)).rejects.toThrow(/docker/);
    expect((await host.run("docker", ["inspect", name], process.cwd())).exitCode).not.toBe(0);
  });

  it("gives up when the server never accepts the credentials", async () => {
    const wrong = new URL(url);
    wrong.password = "wrong";
    await expect(new DockerPostgresServer(host, container, undefined, 0).start(wrong.toString()))
      .rejects.toThrow(/did not become ready/);
  });

  it("starts a fresh container, then removes it", async () => {
    const free = new URL(url);
    free.port = String(await freePort());
    const server = new DockerPostgresServer(host, `${container}-own`, undefined);
    try {
      await server.start(free.toString());
      const db = new PostgresDatabase(free.toString());
      expect(await db.query("SELECT 1 AS one")).toEqual([{ one: 1 }]);
      await db.close();
    } finally {
      await server.stop();
    }
    const gone = await host.run("docker", ["inspect", `${container}-own`], process.cwd());
    expect(gone.exitCode).not.toBe(0);
  }, 120_000);
});
