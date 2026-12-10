import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import { errorMessage } from "../../../shared/helpers/errors/errorMessage.js";
import { PROOF_LANGUAGES } from "../../../domain/constants/proof/PROOF_LANGUAGES.js";
import { ProofRenderer } from "../../classes/render/ProofRenderer.js";
import { QualityRenderer } from "../../classes/render/QualityRenderer.js";
import { TextRenderer } from "../../classes/render/TextRenderer.js";
import type { App } from "../../types/composition/App.js";

interface ToolResult {
  [key: string]: unknown;
  content: { type: "text"; text: string }[];
  isError?: boolean;
}

/**
 * The tools a model gets (ADR 0002). Descriptions are one line because they are sent with every request.
 * There is deliberately no tool to decide an approval, accept a solution or reopen an escalated one: those are
 * human decisions (ADR 0004, ADR 0010), and none to approve or deprecate a proof (ADR 0015).
 */
export function createMcpServer(app: App, renderer = new TextRenderer(), qualityRenderer = new QualityRenderer(),
  proofRenderer = new ProofRenderer()): McpServer {
  const server = new McpServer({ name: "aisdlc", version: "0.1.0" });

  server.registerTool("find_solutions", {
    description: "Find accepted solutions for a task, with their test results and where they were applied.",
    inputSchema: { prompt: z.string().min(3).max(2000) },
  }, ({ prompt }) => run(async () => renderer.matches((await app.lookup.execute(prompt)).matches)));

  server.registerTool("find_proofs", {
    description: "Find approved good-practice code and steps to copy or adapt. Returns at most 5, 60 lines each.",
    inputSchema: { query: z.string().min(3).max(2000), language: z.enum(PROOF_LANGUAGES).optional() },
  }, ({ query, language }) => run(async () => proofRenderer.found(await app.findProofs.execute(query, language))));

  server.registerTool("check_plan", {
    description: "Check a numbered Markdown plan against approved proofs before coding: a proof or a GAP per step.",
    inputSchema: { plan: z.string().min(3).max(50_000), language: z.enum(PROOF_LANGUAGES).optional() },
  }, ({ plan, language }) => run(async () => proofRenderer.check(await app.checkPlan.execute(plan, language))));

  server.registerTool("search_docs", {
    description: "Search the local official docs, by language and/or framework. Returns at most 5 sections.",
    inputSchema: {
      query: z.string().min(2).max(300),
      language: z.string().max(20).optional(),
      framework: z.string().max(40).optional(),
      version: z.string().max(20).optional(),
    },
  }, ({ query, language, framework, version }) => run(async () => renderer.chunks(await app.searchDocs.execute(query, {
    ...(language ? { language } : {}), ...(framework ? { framework } : {}), ...(version ? { version } : {}),
  }))));

  // Request-only: missing pages wait for the engineer's `aisdlc approve` (ADR 0004); nothing here approves.
  server.registerTool("sync_documentation", {
    description: "Sync local docs with config/sources.yaml. Missing pages are only requested; the engineer approves.",
    inputSchema: {
      ids: z.array(z.string().max(100)).max(100).optional(),
      framework: z.string().max(40).optional(),
      version: z.string().max(20).optional(),
    },
  }, ({ ids, framework, version }) => run(async () => renderer.sync(await app.syncDocumentation.execute({
    ...(ids ? { ids } : {}), ...(framework ? { framework } : {}), ...(version ? { version } : {}),
  }))));

  server.registerTool("search_code", {
    description: "Search a mirrored repository for identifiers. Returns at most 5 lines.",
    inputSchema: { repository: z.string().max(100), query: z.string().min(2).max(200) },
  }, ({ repository, query }) => run(async () => renderer.locations(await app.browseCode.search(repository, query))));

  server.registerTool("read_snippet", {
    description: "Read at most 40 lines of a file in a mirrored repository.",
    inputSchema: {
      repository: z.string().max(100),
      path: z.string().max(500),
      startLine: z.number().int().min(1),
      endLine: z.number().int().min(1),
    },
  }, ({ repository, path, startLine, endLine }) =>
    run(() => app.browseCode.read(repository, path, startLine, endLine)));

  server.registerTool("request_approval", {
    description: "Ask the engineer to approve downloading a doc (target: source id) or cloning a repo (target: https URL).",
    inputSchema: {
      kind: z.enum(["download", "clone"]),
      target: z.string().max(500),
      reason: z.string().min(3).max(300),
    },
  }, ({ kind, target, reason }) => run(async () => {
    if (kind === "clone") return `${renderer.approval(await app.requestClone.execute(target, reason))}. Wait for the engineer.`;
    const result = await app.requestDocs.execute(target, reason);
    if (result.kind === "present") return `${target} is already available; use search_docs.`;
    if (result.kind === "unknown") return `${target} has no known official source. Tell the engineer; do not continue.`;
    return `${renderer.approval(result.approval)}. Wait for the engineer.`;
  }));

  server.registerTool("propose_solution", {
    description: "Save your solution as a draft for evaluation and human review. diff is a unified diff.",
    inputSchema: {
      prompt: z.string().min(3).max(2000),
      summary: z.string().min(3).max(300),
      diff: z.string().max(200_000),
    },
  }, ({ prompt, summary, diff }) => run(async () => {
    const solution = await app.proposeSolution.execute(prompt, summary, diff);
    return `draft solution ${solution.id} saved. Evaluate it with run_evaluations.`;
  }));

  server.registerTool("run_evaluations", {
    description: "Run the tests and SonarQube on a draft. Fix every issue it lists, then revise_solution and run it again.",
    inputSchema: { solutionId: z.string().max(100), repository: z.string().max(100) },
  }, ({ solutionId, repository }) => run(async () =>
    renderer.evaluation(solutionId, repository, await app.evaluateSolution.execute(solutionId, repository))));

  server.registerTool("run_quality", {
    description: "Run linters, then SonarQube, on a linked repository. Fix every finding and rerun until it says PASSED.",
    inputSchema: { repository: z.string().max(100) },
  }, ({ repository }) => run(async () => {
    const entry = (await app.linkRepository.list()).find((e) => e.name.toLowerCase() === repository.toLowerCase());
    if (!entry) throw new DomainError(`${repository} is not a linked repository; ask the engineer to link it.`);
    return qualityRenderer.result(await app.qualityCheck.execute(entry.path));
  }));

  server.registerTool("revise_solution", {
    description: "Replace a draft's diff with your fixed version. diff is the whole change as a unified diff.",
    inputSchema: { solutionId: z.string().max(100), diff: z.string().max(200_000) },
  }, ({ solutionId, diff }) => run(async () => {
    const solution = await app.reviseSolution.execute(solutionId, diff);
    return `draft ${solution.id} revised. Run run_evaluations again.`;
  }));

  return server;
}

/** Domain errors go back to the model as a readable tool error; anything else is reported without internals. */
async function run(work: () => string | Promise<string>): Promise<ToolResult> {
  try {
    return { content: [{ type: "text", text: await work() }] };
  } catch (error) {
    const text = error instanceof DomainError ? error.message : `Tool failed: ${errorMessage(error).split("\n")[0] ?? ""}`;
    return { content: [{ type: "text", text }], isError: true };
  }
}
