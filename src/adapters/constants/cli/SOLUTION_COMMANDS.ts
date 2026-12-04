import { readFileSync } from "node:fs";
import path from "node:path";
import { toProofLanguage } from "../../../domain/helpers/proof/toProofLanguage.js";
import { FrontDoor } from "../../classes/frontdoor/FrontDoor.js";
import { ProofRenderer } from "../../classes/render/ProofRenderer.js";
import { TextRenderer } from "../../classes/render/TextRenderer.js";
import { positional } from "../../helpers/cli/positional.js";
import { required } from "../../helpers/cli/required.js";
import { withNote } from "../../helpers/cli/withNote.js";
import type { CliCommand } from "../../interfaces/cli/CliCommand.js";

const renderer = new TextRenderer();
const proofRenderer = new ProofRenderer();

/** Finding, proposing, evaluating and accepting solutions. */
export const SOLUTION_COMMANDS: CliCommand[] = [
  {
    name: "lookup",
    usage: 'lookup "<prompt>"                       find an accepted solution, or get a model brief',
    run: async (app, args) => {
      const decision = await new FrontDoor(app.lookup, app.findProofs).route(positional(args, 0, "prompt"));
      return decision.kind === "suggestion" ? decision.reply : `No confident match. Model session brief:\n${decision.brief}`;
    },
  },
  {
    name: "accept",
    usage: 'accept <solutionId> --prompt "<p>" [--plan <name>]   add a suggestion to the implementation plan',
    run: async (app, args) => {
      const solution = await app.acceptSuggestion.execute(positional(args, 0, "solution id"), required(args, "prompt"),
        args.options.plan ?? "current");
      return `${solution.id} added to plan ${args.options.plan ?? "current"}.`;
    },
  },
  {
    name: "reject",
    usage: 'reject <solutionId> --prompt "<p>" --reason "<why>"  reject a suggestion; prints the model brief',
    run: async (app, args) => (await app.rejectSuggestion
      .execute(positional(args, 0, "solution id"), required(args, "prompt"), required(args, "reason")))
      .toPrompt(),
  },
  {
    name: "plan",
    usage: "plan [--plan <name>] | plan check <file> [--language <language>]   the implementation plan; check a plan " +
      "against the approved proofs (exit code 1 when a step has no proof)",
    run: async (app, args) => {
      if (args.positionals[0] === "check") {
        const file = path.resolve(positional(args, 1, "plan file"));
        const language = args.options.language ? toProofLanguage(args.options.language) : undefined;
        const report = await app.checkPlan.execute(readFileSync(file, "utf8"), language);
        return { text: proofRenderer.check(report), exitCode: report.steps.every((s) => s.match) ? 0 : 1 };
      }
      const items = await app.plan(args.options.plan ?? "current");
      return items.length ? items.map((s) => `- ${s.id}: ${s.summary}`).join("\n") : "The plan is empty.";
    },
  },
  {
    name: "propose",
    usage: 'propose --prompt "<p>" --summary "<s>" --diff-file <file>   save a draft solution',
    run: async (app, args) => {
      const diff = args.options["diff-file"] ? readFileSync(args.options["diff-file"], "utf8") : "";
      const solution = await app.proposeSolution.execute(required(args, "prompt"), required(args, "summary"), diff);
      return { text: `draft ${solution.id}`, remember: { solution: solution.id } };
    },
  },
  {
    name: "eval",
    usage: "eval <solutionId> --repo <mirror>         run every gate and SonarQube; lists what to fix; writes the PR report",
    run: async (app, args) => {
      const id = positional(args, 0, "solution id");
      const repo = required(args, "repo");
      const note = await app.linkRepository.uncommittedNote(repo);
      return withNote(note, renderer.evaluation(id, repo, await app.evaluateSolution.execute(id, repo)));
    },
  },
  {
    name: "revise",
    usage: 'revise <solutionId> --diff-file <file> [--summary "<s>"]   replace a draft\'s diff, for example after a failed eval',
    run: async (app, args) => {
      const diff = readFileSync(required(args, "diff-file"), "utf8");
      const solution = await app.reviseSolution.execute(positional(args, 0, "solution id"), diff, args.options.summary);
      return `draft ${solution.id} revised. Evaluate it again with eval.`;
    },
  },
  {
    name: "reopen",
    usage: "reopen <solutionId>                       hand an escalated solution back as a draft (a human only)",
    run: async (app, args) => {
      const solution = await app.reopenSolution.execute(positional(args, 0, "solution id"));
      return `${solution.id} is a draft again; its fix attempts start from zero.`;
    },
  },
  {
    name: "report",
    usage: 'report <solutionId> [--summary "<s>"]    (re)write the PR report',
    run: async (app, args) => (await app.writeReport.execute(positional(args, 0, "solution id"), args.options.summary)).markdown,
  },
  {
    name: "solution-accept",
    usage: "solution-accept <solutionId>              accept an evaluated solution; it can be suggested from now on",
    run: async (app, args) => `${(await app.acceptSolution.execute(positional(args, 0, "solution id"))).id} accepted.`,
  },
  {
    name: "applied",
    usage: "applied <solutionId> --repo <r> --commit <sha> --files a,b [--pr <url>]   record where it was applied",
    run: async (app, args) => {
      await app.recordApplication.execute({
        solutionId: positional(args, 0, "solution id"),
        repository: required(args, "repo"),
        commit: required(args, "commit"),
        files: required(args, "files").split(",").map((f) => f.trim()).filter(Boolean),
        ...(args.options.pr ? { pullRequestUrl: args.options.pr } : {}),
      });
      return "Recorded.";
    },
  },
];
