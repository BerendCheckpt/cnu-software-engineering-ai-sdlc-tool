import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DecideApproval } from "../src/application/classes/approval/DecideApproval.js";
import { RequestApproval } from "../src/application/classes/approval/RequestApproval.js";
import { LookupSolutions } from "../src/application/classes/solution/LookupSolutions.js";
import { AcceptSuggestion } from "../src/application/classes/solution/AcceptSuggestion.js";
import { RejectSuggestion } from "../src/application/classes/solution/RejectSuggestion.js";
import { AcceptSolution } from "../src/application/classes/solution/AcceptSolution.js";
import { ProposeSolution } from "../src/application/classes/solution/ProposeSolution.js";
import { RecordApplication } from "../src/application/classes/solution/RecordApplication.js";
import type { PostgresDatabase } from "../src/infrastructure/classes/postgres/PostgresDatabase.js";
import { PostgresApprovalStore } from "../src/infrastructure/classes/postgres/PostgresApprovalStore.js";
import { PostgresSolutionStore } from "../src/infrastructure/classes/postgres/PostgresSolutionStore.js";
import { testDatabase } from "./helpers.js";

describe("knowledge use cases", () => {
  let db: PostgresDatabase;
  let store: PostgresSolutionStore;
  let lookup: LookupSolutions;

  /** Proposes, evaluates and accepts a solution, as the real flow would. */
  async function acceptedSolution(prompt: string, summary: string): Promise<string> {
    const solution = await new ProposeSolution(store).execute(prompt, summary, "diff --git a/x b/x");
    solution.moveTo("evaluated");
    await store.save(solution);
    return (await new AcceptSolution(store).execute(solution.id)).id;
  }

  beforeEach(() => {
    db = testDatabase();
    store = new PostgresSolutionStore(db);
    lookup = new LookupSolutions(store);
  });

  afterEach(async () => { await db.close(); });

  it("suggests an accepted solution for the same prompt worded differently", async () => {
    const id = await acceptedSolution("Add a minimal API endpoint for Orders", "Minimal API endpoint");
    const result = await lookup.execute("add minimal api endpoint for order");
    expect(result.decision).toBe("suggest");
    expect(result.matches[0]?.solution.id).toBe(id);
    expect(result.matches[0]?.exact).toBe(true);
  });

  it("suggests on a close BM25 match", async () => {
    const id = await acceptedSolution("Add a minimal API endpoint for Orders with validation", "Minimal API endpoint");
    await acceptedSolution("Write xunit tests for the pricing service", "Pricing tests");
    const result = await lookup.execute("minimal API endpoint for orders with input validation");
    expect(result.decision).toBe("suggest");
    expect(result.matches[0]?.solution.id).toBe(id);
  });

  it("goes to a model when the overlap is too small", async () => {
    await acceptedSolution("Add a minimal API endpoint for Orders", "Minimal API endpoint");
    expect((await lookup.execute("Refactor the Angular order list to signals")).decision).toBe("model");
  });

  it("never suggests a draft", async () => {
    await new ProposeSolution(store).execute("Add a minimal API endpoint for Orders", "draft", "");
    expect((await lookup.execute("Add a minimal API endpoint for Orders")).matches).toHaveLength(0);
  });

  it("shows where a suggestion was applied", async () => {
    const id = await acceptedSolution("Add a minimal API endpoint for Orders", "Minimal API endpoint");
    await new RecordApplication(store).execute({ solutionId: id, repository: "shop-api", commit: "abc123", files: ["Orders.cs"] });
    expect((await lookup.execute("Add a minimal API endpoint for Orders")).matches[0]?.applications[0]?.repository).toBe("shop-api");
  });

  it("adds an accepted suggestion to the implementation plan", async () => {
    const id = await acceptedSolution("Add a minimal API endpoint for Orders", "Minimal API endpoint");
    await new AcceptSuggestion(store).execute(id, "Orders endpoint please");
    expect((await store.plan("current")).map((s) => s.id)).toEqual([id]);
  });

  it("turns a rejection into a session brief that carries the reason", async () => {
    const id = await acceptedSolution("Add a minimal API endpoint for Orders", "Minimal API endpoint");
    const brief = await new RejectSuggestion(store, lookup).execute(id, "Add a minimal API endpoint for Orders", "We use controllers");
    expect(brief.toPrompt()).toContain("We use controllers");
    expect(brief.toPrompt()).toContain(id);
  });

  it("requires a reason to reject", async () => {
    const id = await acceptedSolution("Add endpoint", "Endpoint");
    await expect(new RejectSuggestion(store, lookup).execute(id, "Add endpoint", " ")).rejects.toThrow(/Say why/);
  });
});

describe("approval use cases", () => {
  it("returns the same pending request when asked twice, and only a decision changes it", async () => {
    const db = testDatabase();
    const store = new PostgresApprovalStore(db);
    const request = new RequestApproval(store);
    const first = await request.execute("download", "dotnet-10-sdk", "migration needs it");
    expect((await request.execute("download", "dotnet-10-sdk", "again")).id).toBe(first.id);

    await new DecideApproval(store).approve(first.id, "engineer");
    expect((await store.get(first.id))?.status).toBe("approved");
    expect(await store.pending()).toHaveLength(0);
    await db.close();
  });
});
