import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { inject } from "vitest";
import { SonarFixLoop } from "../src/application/classes/quality/SonarFixLoop.js";
import type { DocSource } from "../src/domain/interfaces/docs/DocSource.js";
import type { FrameworkRule } from "../src/domain/interfaces/docs/FrameworkRule.js";
import type { AnchorStyle } from "../src/domain/types/docs/AnchorStyle.js";
import { QualityPolicy } from "../src/domain/classes/quality/QualityPolicy.js";
import { PostgresDatabase } from "../src/infrastructure/classes/postgres/PostgresDatabase.js";
import { PostgresFixLoopStore } from "../src/infrastructure/classes/postgres/PostgresFixLoopStore.js";
import { EscalationReportWriter } from "../src/infrastructure/classes/reporting/EscalationReportWriter.js";
import { FileProfileSource } from "../src/infrastructure/classes/quality/FileProfileSource.js";
import type { IDocFetcher } from "../src/ports/interfaces/docs/IDocFetcher.js";
import type { IIssueTracker } from "../src/ports/interfaces/quality/IIssueTracker.js";
import type { IRepoMirror } from "../src/ports/interfaces/repository/IRepoMirror.js";
import type { ISourceCatalog } from "../src/ports/interfaces/docs/ISourceCatalog.js";

export function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), "aisdlc-"));
}

/** A committed git repository with the given files, inside `root`. */
export function gitRepo(root: string, name: string, files: Record<string, string>): string {
  const dir = path.join(root, name);
  mkdirSync(dir, { recursive: true });
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q");
  git("add", ".");
  git("-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "init");
  return dir;
}

export class FakeCatalog implements ISourceCatalog {
  constructor(
    private readonly sources: DocSource[],
    private readonly hosts = ["learn.microsoft.com"],
    private readonly rules: Record<string, FrameworkRule> = { dotnet: { languages: ["csharp"], versionFrom: "dotnet" } },
    private readonly styles: Record<string, AnchorStyle> = {},
  ) {}
  docHosts() { return this.hosts; }
  repositoryHosts() { return ["github.com"]; }
  find(id: string) { return this.sources.find((s) => s.id === id); }
  all() { return this.sources; }
  frameworks() { return this.rules; }
  anchorStyles() { return this.styles; }
}

export class FakeFetcher implements IDocFetcher {
  calls = 0;
  constructor(private readonly markdown: string, private readonly fail = false) {}
  fetchMarkdown(): Promise<string> {
    this.calls++;
    if (this.fail) return Promise.reject(new Error("network down"));
    return Promise.resolve(this.markdown);
  }
}

export const DOTNET_10: DocSource = {
  id: "dotnet-10-compat",
  framework: "dotnet",
  version: "10",
  url: "https://learn.microsoft.com/en-us/dotnet/core/compatibility/10",
};

/** Stands in for `gh issue create`: records what would have been opened. */
export class FakeIssueTracker implements IIssueTracker {
  opened: { remoteUrl: string | undefined; title: string; body: string }[] = [];
  constructor(private readonly answer = "https://github.com/org/shop/issues/1") {}
  open(remoteUrl: string | undefined, title: string, bodyFile: string): Promise<string> {
    this.opened.push({ remoteUrl, title, body: readFileSync(bodyFile, "utf8") });
    return Promise.resolve(this.answer);
  }
}

/**
 * A knowledge store of its own: a fresh schema in the run's PostgreSQL container (test/postgres.setup.ts), so
 * tests never see each other's rows. It connects on first use.
 */
export function testDatabase(): PostgresDatabase {
  return new PostgresDatabase(inject("databaseUrl"), `t_${randomBytes(8).toString("hex")}`);
}

/** A fix loop on its own store: BLOCKER and HIGH block, MEDIUM is reported. */
export function fixLoopFor(options: { maxFixAttempts?: number; tracker?: IIssueTracker; db?: PostgresDatabase } = {}): SonarFixLoop {
  return new SonarFixLoop(new PostgresFixLoopStore(options.db ?? testDatabase()),
    new QualityPolicy(["BLOCKER", "HIGH"], ["MEDIUM"], options.maxFixAttempts ?? 3), new EscalationReportWriter(),
    options.tracker ?? new FakeIssueTracker(), path.join(tempDir(), "escalations"), ignoreProgress);
}

/** A progress callback that discards every message. */
export function ignoreProgress(): void {
  return undefined;
}

/** Returns `value`, or fails the test with `what` when it is missing. */
export function defined<T>(value: T | null | undefined, what = "value"): T {
  if (value === undefined || value === null) throw new Error(`expected ${what} to be defined`);
  return value;
}

/** The linter profiles aisdlc ships, in config/quality/profiles. */
export function shippedProfiles(): FileProfileSource {
  return new FileProfileSource(path.resolve("config", "quality", "profiles"));
}

/** A mirror that only knows its remote, for code that escalates. */
export function mirrorWithRemote(remote?: string): IRepoMirror {
  return { remoteUrl: () => Promise.resolve(remote) } as unknown as IRepoMirror;
}
