import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { App } from "../src/adapters/types/composition/App.js";
import { appPaths, createApp } from "../src/adapters/composition.js";
import { EvaluationResult } from "../src/domain/classes/evaluation/EvaluationResult.js";
import { Solution } from "../src/domain/classes/solution/Solution.js";
import { SAMPLE_RULE } from "../src/infrastructure/constants/reporting/SAMPLE_RULE.js";
import { MarkdownSkillWriter } from "../src/infrastructure/classes/reporting/MarkdownSkillWriter.js";
import { QUALITY_DONE } from "../src/shared/constants/quality/QUALITY_DONE.js";
import { defined, gitRepo, tempDir, testDatabase } from "./helpers.js";

describe("crystallized migration skills", () => {
  it("each say that passing tests are not enough where samples exist, in the template's words", () => {
    const root = path.resolve("skills", "migrations");
    for (const skill of readdirSync(root)) {
      const text = readFileSync(path.join(root, skill, "SKILL.md"), "utf8").replaceAll("\r\n", "\n");
      expect(text, skill).toContain(SAMPLE_RULE.join("\n"));
    }
  });

  it("each say when a migration is done in the template's zero-tolerance words (ADR 0014)", () => {
    const root = path.resolve("skills", "migrations");
    const skills = readdirSync(root);
    expect(skills).toEqual(expect.arrayContaining(["angular20-to-angular22", "net9-to-net10"]));
    for (const skill of skills) {
      const text = readFileSync(path.join(root, skill, "SKILL.md"), "utf8").replaceAll("\r\n", "\n");
      expect(text, skill).toContain(defined(QUALITY_DONE[0]));
      expect(text, skill).toContain(["## Done when", "", ...QUALITY_DONE, ""].join("\n"));
    }
  });
});

describe("MarkdownSkillWriter", () => {
  it("puts the zero-tolerance criterion first under Done when, before the gate table", () => {
    const text = new MarkdownSkillWriter().render({
      path: { from: "net9", to: "net10", sourceDocs: ["dotnet-9-compat"], targetDocs: ["dotnet-10-compat"] },
      solution: Solution.propose("migrate", "Counter on .NET 10", ""),
      steps: "1. Set `<TargetFramework>` to `net10.0`.",
      docs: [],
      evaluations: [new EvaluationResult("xunit", true, "12/12 passed")],
      applications: [],
    });
    expect(text).toContain(["## Done when", "", ...QUALITY_DONE, "", "Every gate that passed before"].join("\n"));
    expect(text.indexOf(defined(QUALITY_DONE[0]))).toBeLessThan(text.indexOf("| Gate | Result | Details |"));
  });
});

const STEPS = "1. Set `<TargetFramework>` to `net10.0`.\n2. Update `Microsoft.*` packages to 10.x.\n";

describe("crystallizing a migration", () => {
  let app: App;
  let home: string;
  let passing = true;

  beforeEach(() => {
    home = tempDir();
    cpSync(path.resolve("config"), path.join(home, "config"), { recursive: true });
    gitRepo(path.join(home, "mirrors"), "counter", { "src/Counter.csproj": "<Project />\n" });
    const gate = { kind: "xunit" as const, evaluate: () => Promise.resolve(new EvaluationResult("xunit", passing, passing ? "12/12 passed" : "11/12 passed")) };
    app = createApp(appPaths(home), { evaluators: [gate], database: testDatabase() });
    passing = true;
  });

  afterEach(async () => { await app.close(); });

  const acceptedMigration = async () => {
    const solution = await app.proposeSolution.execute("migrate counter from net9 to net10", "Counter on .NET 10", "");
    await app.evaluateSolution.execute(solution.id, "counter");
    await app.acceptSolution.execute(solution.id);
    return solution.id;
  };

  it("needs an accepted solution with passing gates", async () => {
    const draft = await app.proposeSolution.execute("migrate", "Draft only", "");
    await expect(app.requestCrystallization.execute(draft.id, "net9", "net10", STEPS)).rejects.toThrow(/only an accepted one/);

    passing = false;
    const failing = await app.proposeSolution.execute("migrate", "Fails", "");
    await app.evaluateSolution.execute(failing.id, "counter");
    await expect(app.acceptSolution.execute(failing.id)).rejects.toThrow();

    passing = true;
    const id = await acceptedMigration();
    await expect(app.requestCrystallization.execute(id, "net9", "cobol", STEPS)).rejects.toThrow(/No migration from net9 to cobol/);
    await expect(app.requestCrystallization.execute(id, "net9", "net10", " ")).rejects.toThrow(/steps/);
  }, 30_000); // three evaluations on real git checkouts: near 6 s in a busy full run

  it("writes exactly the reviewed draft as the skill, once, after a human approved it", async () => {
    const id = await acceptedMigration();
    const { draftPath, approval } = await app.requestCrystallization.execute(id, "net9", "net10", STEPS);
    const draft = readFileSync(draftPath, "utf8");
    expect(draft).toContain("name: migrate-net9-to-net10");
    expect(draft).toContain("Set `<TargetFramework>` to `net10.0`");
    expect(draft).toContain("https://learn.microsoft.com/en-us/aspnet/core/migration/90-to-100");
    expect(draft).toContain("| xunit | passed | 12/12 passed |");
    expect(draft).toContain(SAMPLE_RULE.join("\n"));

    // Nothing is written before the approval, and an edited draft is not what was reviewed.
    await expect(app.crystallizeMigration.execute(approval)).rejects.toThrow(/pending, not approved/);
    writeFileSync(draftPath, `${draft}\nsneaked in\n`);
    const approved = await app.decideApproval.approve(approval.id, "engineer");
    await expect(app.crystallizeMigration.execute(approved)).rejects.toThrow(/changed after it was reviewed/);
    writeFileSync(draftPath, draft);

    const skillPath = await app.crystallizeMigration.execute(defined(await app.approvals.get(approval.id), "approval"));
    expect(readFileSync(skillPath, "utf8")).toBe(draft);
    expect((await app.approvals.get(approval.id))?.status).toBe("executed");
    await expect(app.requestCrystallization.execute(id, "net9", "net10", STEPS)).rejects.toThrow(/only an accepted one|already exists/);

    // From now on the migration answers with the skill and plans nothing.
    const outcome = await app.planMigration.execute({ from: "net9", to: "net10", repository: "counter" });
    expect(outcome).toEqual({ kind: "skill", skill: { from: "net9", to: "net10", skillPath } });
    expect(existsSync(path.join(home, "skills", "migrations", "net9-to-net10", "SKILL.md"))).toBe(true);
  });
});
