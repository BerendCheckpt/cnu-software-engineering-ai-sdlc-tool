import { DatabaseSync } from "node:sqlite";
import { beforeAll, describe, expect, it } from "vitest";
import { LookupSolutions } from "../src/application/classes/solution/LookupSolutions.js";
import { DEFAULT_THRESHOLDS } from "../src/application/constants/solution/DEFAULT_THRESHOLDS.js";
import { TextNormalizer } from "../src/domain/classes/knowledge/TextNormalizer.js";
import { Solution } from "../src/domain/classes/solution/Solution.js";
import { PostgresSolutionStore } from "../src/infrastructure/classes/postgres/PostgresSolutionStore.js";
import { testDatabase } from "./helpers.js";

/** Accepted solutions and the prompt each one answered: several share common words on purpose. */
const CORPUS: Record<string, string> = {
  s01: "add retry to the sonar fix loop",
  s02: "add unit test for the fix loop",
  s03: "add a repository class for orders in the angular service",
  s04: "add angular component test with vitest",
  s05: "migrate angular 20 routing guards to functional guards",
  s06: "migrate angular 20 forms to typed forms",
  s07: "replace http client calls with https in the gateway",
  s08: "escape backslashes in markdown table cells",
  s09: "add xunit test for the order repository",
  s10: "add vitest test for the order service",
  s11: "configure dependabot for npm weekly updates",
  s12: "add eslint typescript strict type checked config",
  s13: "move cleanup batches to jsonb documents",
  s14: "add gitleaks secret scan to the cleanup gates",
  s15: "add angular service test with vitest",
};

/** What the front door should do with each prompt: the solution to suggest, or "model". */
const LABELLED: [string, string][] = [
  ["add retry to sonar fix loop please", "s01"],
  ["escape backslash in markdown table", "s08"],
  ["migrate angular 20 routing guard", "s05"],
  ["add gitleaks scan to cleanup gates", "s14"],
  ["typed forms for angular 20 migration", "s06"],
  ["dependabot weekly npm updates", "s11"],
  ["eslint strict type checked typescript", "s12"],
  ["cleanup batches as jsonb documents", "s13"],
  ["replace http calls with https in gateway", "s07"],
  ["add test", "model"],
  ["add angular test", "model"],
  ["deploy to kubernetes with helm", "model"],
  ["write a vitest test", "model"],
  // A rare word from another solution makes it ambiguous: hand it to the model instead of guessing.
  ["add unit test loop sonar", "model"],
  ["add vitest order service secret scan", "model"],
];

/** Near-paraphrases: each stored prompt with one word dropped and one or two borrowed, from a fixed seed. */
const PARAPHRASES = 400;

const normalizer = new TextNormalizer();

function paraphrases(): string[] {
  const prompts = Object.values(CORPUS).map((p) => normalizer.terms(p));
  const vocabulary = [...new Set(prompts.flat())].sort((a, b) => a.localeCompare(b));
  let seed = 42;
  const pick = (length: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * length);
  };
  return Array.from({ length: PARAPHRASES }, () => {
    const words = [...(prompts[pick(prompts.length)] ?? [])];
    words.splice(pick(words.length), 1);
    const borrowed = 1 + pick(2);
    for (let i = 0; i < borrowed; i++) words.push(vocabulary[pick(vocabulary.length)] ?? "");
    return words.join(" ");
  });
}

function dice(a: string[], b: string[]): number {
  const left = new Set(a);
  const right = new Set(b);
  if (!left.size || !right.size) return 0;
  return (2 * [...left].filter((t) => right.has(t)).length) / (left.size + right.size);
}

/**
 * The front door as it was on SQLite FTS5 (ADR 0003), as the reference: exact hash first, then FTS5 bm25 order and
 * score, with the same rule (top overlaps 0.6 and leads the runner-up's relevance by 20%).
 */
function fts5Reference(): (prompt: string) => string {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE prompts (id INTEGER PRIMARY KEY, solution_id TEXT NOT NULL, hash TEXT NOT NULL, normalized TEXT NOT NULL);
    CREATE VIRTUAL TABLE prompts_fts USING fts5(normalized, content='prompts', content_rowid='id');`);
  for (const [id, prompt] of Object.entries(CORPUS)) {
    const normalized = normalizer.normalize(prompt);
    const row = db.prepare("INSERT INTO prompts (solution_id, hash, normalized) VALUES (?, ?, ?)").run(id, normalizer.hash(prompt), normalized);
    db.prepare("INSERT INTO prompts_fts (rowid, normalized) VALUES (?, ?)").run(row.lastInsertRowid, normalized);
  }
  return (prompt) => {
    const exact = db.prepare("SELECT solution_id FROM prompts WHERE hash = ?").get(normalizer.hash(prompt)) as { solution_id: string } | undefined;
    if (exact) return exact.solution_id;
    const terms = normalizer.terms(prompt);
    if (!terms.length) return "model";
    const query = [...new Set(terms)].map((t) => `"${t.replaceAll('"', '""')}"*`).join(" OR ");
    const rows = db.prepare(`SELECT p.solution_id, p.normalized, bm25(prompts_fts) AS score FROM prompts_fts
      JOIN prompts p ON p.id = prompts_fts.rowid WHERE prompts_fts MATCH ? ORDER BY score LIMIT 20`).all(query) as
      { solution_id: string; normalized: string; score: number }[];
    const seen = new Set<string>();
    const [top, runnerUp] = rows.filter((r) => !seen.has(r.solution_id) && seen.add(r.solution_id));
    if (!top || dice(terms, top.normalized.split(" ")) < DEFAULT_THRESHOLDS.minimumOverlap) return "model";
    if (runnerUp && -top.score < -runnerUp.score * (1 + DEFAULT_THRESHOLDS.minimumLead)) return "model";
    return top.solution_id;
  };
}

describe("front-door decisions on PostgreSQL match FTS5 bm25 (ADR 0016)", () => {
  let decideNow: (prompt: string) => Promise<string>;
  let decideBefore: (prompt: string) => string;

  beforeAll(async () => {
    const store = new PostgresSolutionStore(testDatabase());
    for (const [id, prompt] of Object.entries(CORPUS)) {
      await store.save(Solution.restore({ id, prompt, summary: id, diff: "", state: "accepted", createdAt: "2026-12-01T00:00:00.000Z" }));
      await store.indexPrompt(id, prompt);
    }
    const lookup = new LookupSolutions(store);
    decideNow = async (prompt) => {
      const result = await lookup.execute(prompt);
      return result.decision === "suggest" ? result.matches[0]?.solution.id ?? "model" : "model";
    };
    decideBefore = fts5Reference();
  });

  it("suggests the right solution, and hands ambiguous or unknown prompts to the model", async () => {
    const decisions = [];
    for (const [prompt] of LABELLED) decisions.push([prompt, await decideNow(prompt)]);
    expect(decisions).toEqual(LABELLED);
  });

  it(`decides exactly as the FTS5 front door did, on ${String(PARAPHRASES)} near-paraphrases`, async () => {
    const differences = [];
    for (const prompt of [...LABELLED.map(([p]) => p), ...paraphrases()]) {
      const now = await decideNow(prompt);
      const before = decideBefore(prompt);
      if (now !== before) differences.push({ prompt, now, before });
    }
    expect(differences).toEqual([]);
  }, 60_000);
});
