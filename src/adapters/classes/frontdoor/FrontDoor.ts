import type { FindProofs } from "../../../application/classes/proof/FindProofs.js";
import type { LookupSolutions } from "../../../application/classes/solution/LookupSolutions.js";
import { SessionBrief } from "../../../domain/classes/knowledge/SessionBrief.js";
import type { FrontDoorDecision } from "../../types/frontdoor/FrontDoorDecision.js";
import { TextRenderer } from "../render/TextRenderer.js";

/** How many approved proofs a model session's brief names (ADR 0015). */
const BRIEF_PROOFS = 3;

/**
 * The deterministic step in front of any model (ADR 0001). cnu-claude-agent calls `route` before `query()`;
 * a suggestion is returned to the engineer as is, at zero model tokens. A model session starts from a brief that
 * names the approved proofs about the task.
 */
export class FrontDoor {
  constructor(
    private readonly lookup: LookupSolutions,
    private readonly proofs?: FindProofs,
    private readonly renderer = new TextRenderer(),
  ) {}

  async route(prompt: string): Promise<FrontDoorDecision> {
    const result = await this.lookup.execute(prompt);
    if (result.decision === "suggest") {
      return {
        kind: "suggestion",
        reply: [
          "An accepted solution exists for this request:",
          this.renderer.matches(result.matches),
          "Accept it to add it to your implementation plan, or reject it with a reason to work out a new one.",
        ].join("\n"),
        solutionIds: result.matches.map((m) => m.solution.id),
      };
    }
    const proofs = this.proofs ? await this.proofs.relevant(prompt, BRIEF_PROOFS) : [];
    return { kind: "model", brief: new SessionBrief(prompt, result.matches, undefined, proofs).toPrompt() };
  }
}
