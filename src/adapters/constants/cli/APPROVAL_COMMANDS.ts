import { TextRenderer } from "../../classes/render/TextRenderer.js";
import { decider } from "../../helpers/cli/decider.js";
import { positional } from "../../helpers/cli/positional.js";
import type { CliCommand } from "../../interfaces/cli/CliCommand.js";

const renderer = new TextRenderer();

/** The human approval gate: list, approve (and carry out once) or deny. */
export const APPROVAL_COMMANDS: CliCommand[] = [
  {
    name: "approvals",
    usage: "approvals                                 list pending approvals, and approved ones not yet carried out",
    run: async (app) => {
      const open = await app.approvals.open();
      return open.length ? open.map((a) => renderer.approval(a)).join("\n") : "Nothing waiting for approval.";
    },
  },
  {
    name: "approve",
    usage: "approve <approvalId> [--by <name>]        approve, then carry it out once (re-run to retry a failure)",
    run: async (app, args) => {
      const approval = await app.decideApproval.approve(positional(args, 0, "approval id"), decider(args));
      switch (approval.kind) {
        case "download": {
          const { file, chunks } = await app.pullDocs.execute(approval.id);
          return `Downloaded ${approval.target}: ${String(chunks)} sections, ${file}`;
        }
        case "clone":
          return `Mirrored as ${await app.mirrorRepository.execute(approval.id)}.`;
        case "crystallize":
          return `Crystallized: ${await app.crystallizeMigration.execute(approval)}`;
        case "proof": {
          const approved = await app.approveProofs.execute(approval);
          return `Approved ${approved.map((p) => `${p.id} v${String(p.version)}`).join(", ")}.`;
        }
        default:
          return renderer.approval(approval);
      }
    },
  },
  {
    name: "deny",
    usage: "deny <approvalId> [--by <name>]",
    run: async (app, args) => renderer.approval(await app.decideApproval.deny(positional(args, 0, "approval id"), decider(args))),
  },
];
