import { userInfo } from "node:os";
import path from "node:path";
import type { ProofProposal } from "../../../application/interfaces/proof/ProofProposal.js";
import type { Proof } from "../../../domain/classes/proof/Proof.js";
import { toProofKind } from "../../../domain/helpers/proof/toProofKind.js";
import { toProofLanguage } from "../../../domain/helpers/proof/toProofLanguage.js";
import { CommandError } from "../../classes/cli/CommandError.js";
import { ProofRenderer } from "../../classes/render/ProofRenderer.js";
import { positional } from "../../helpers/cli/positional.js";
import { required } from "../../helpers/cli/required.js";
import type { CliCommand } from "../../interfaces/cli/CliCommand.js";
import type { CommandResult } from "../../interfaces/cli/CommandResult.js";

const USAGE = "proof import [<folder>] | proof crystallize <solutionId> --id <id> --title <title> --language <language> " +
  "[--kind snippet|template|steps] [--tags a,b] | proof list | proof show <id> [--version <n>] | " +
  "proof deprecate <id> --reason <text> | proof find <text> [--language <language>]";

const renderer = new ProofRenderer();

const line = (p: Proof) =>
  `${p.id} v${String(p.version)} ${p.state} ${p.kind} ${p.language}${p.always ? " always" : ""}: ${p.title}`;

function proposal(result: ProofProposal): CommandResult {
  const lines = [
    ...(result.created.length ? [`new: ${result.created.join(", ")}`] : []),
    ...(result.changed.length ? [`changed: ${result.changed.join(", ")} (the approved version stays in use until this is approved)`] : []),
    ...(result.unchanged.length ? [`unchanged: ${result.unchanged.join(", ")}`] : []),
    ...result.failed.map((f) => `not saved: ${f.id}: ${f.message}`),
  ];
  const approval = result.approval;
  lines.push(approval
    ? `approval ${approval.id} (${approval.status}) covers ${String(result.drafts.length)} draft(s). Review each with ` +
      `aisdlc proof show <id>, then run aisdlc approve ${approval.id} yourself at a terminal.`
    : "Nothing to approve.");
  return { text: lines.join("\n"), exitCode: result.failed.length ? 1 : 0 };
}

/** The version to show: the one asked for, else the waiting draft, else the one in use, else the newest. */
function pick(versions: Proof[], version: string | undefined): Proof | undefined {
  if (version !== undefined) return versions.find((v) => v.version === Number(version));
  return versions.find((v) => v.state === "draft") ?? versions.find((v) => v.state === "approved") ?? versions.at(-1);
}

/** Good-practice proofs (ADR 0015): import or crystallize drafts, a person approves them, and they can be retired. */
export const PROOF_COMMANDS: CliCommand[] = [
  {
    name: "proof",
    usage: `${USAGE}   proofs a person approved; deprecating needs a terminal too`,
    run: async (app, args) => {
      const [action, ...rest] = args.positionals;
      switch (action) {
        case "import":
          return proposal(await app.importProofs.execute(path.resolve(rest[0] ?? app.paths.proofs)));
        case "crystallize":
          return proposal(await app.crystallizeProof.execute(positional(args, 1, "solution id"), {
            id: required(args, "id"),
            title: required(args, "title"),
            language: toProofLanguage(required(args, "language")),
            kind: toProofKind(args.options.kind ?? "snippet"),
            tags: (args.options.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean),
          }));
        case "list": {
          const proofs = await app.proofs.list();
          return proofs.length ? proofs.map(line).join("\n") : "No proofs yet. Import some with aisdlc proof import.";
        }
        case "show": {
          const id = positional(args, 1, "proof id");
          const proof = pick(await app.proofs.versions(id), args.options.version);
          if (!proof) throw new CommandError(`No proof ${id}${args.options.version ? ` v${args.options.version}` : ""}.`);
          return [line(proof), `tags: ${proof.tags.join(", ") || "-"}`, `digest: ${proof.digest}`, "", proof.body].join("\n");
        }
        case "deprecate": {
          const retired = await app.deprecateProof.execute(positional(args, 1, "proof id"), required(args, "reason"),
            args.options.by ?? userInfo().username);
          return retired.map(line).join("\n");
        }
        case "find":
          return renderer.found(await app.findProofs.execute(positional(args, 1, "text"),
            args.options.language ? toProofLanguage(args.options.language) : undefined));
        default:
          throw new CommandError(`Use: ${USAGE}`);
      }
    },
  },
];
