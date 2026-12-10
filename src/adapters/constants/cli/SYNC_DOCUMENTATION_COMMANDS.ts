import type { SyncResult } from "../../../application/interfaces/docs/SyncResult.js";
import { errorMessage } from "../../../shared/helpers/errors/errorMessage.js";
import { TextRenderer } from "../../classes/render/TextRenderer.js";
import { decider } from "../../helpers/cli/decider.js";
import type { CliCommand } from "../../interfaces/cli/CliCommand.js";
import type { ParsedArgs } from "../../interfaces/cli/ParsedArgs.js";
import type { Ask } from "../../types/cli/Ask.js";
import type { App } from "../../types/composition/App.js";

const renderer = new TextRenderer();

/**
 * Keeps `knowledge/docs` and the search index in step with `config/sources.yaml` (ADR 0017). A missing page is only
 * requested; a person at an interactive terminal is asked once to approve and download them all (ADR 0004, 0009).
 */
export const SYNC_DOCUMENTATION_COMMANDS: CliCommand[] = [
  {
    name: "sync-documentation",
    usage: "sync-documentation [<id...> | --framework f [--version v] | --all] [--dry-run]   sync docs with config/sources.yaml",
    run: async (app, args, ask) => {
      const result = await app.syncDocumentation.execute({
        ids: args.positionals,
        ...(args.options.framework ? { framework: args.options.framework } : {}),
        ...(args.options.version ? { version: args.options.version } : {}),
        all: args.options.all !== undefined,
        dryRun: args.options["dry-run"] !== undefined,
      });
      if (ask && result.requested.length) await approveAndDownload(app, args, ask, result);
      return renderer.sync(result);
    },
  },
];

/** The person approves every requested page with one answer; each page is then downloaded on its own. */
async function approveAndDownload(app: App, args: ParsedArgs, ask: Ask, result: SyncResult): Promise<void> {
  const hosts = [...new Set(result.requested.map((r) => new URL(app.sources.find(r.id)?.url ?? "https://unknown").hostname))];
  const answer = await ask(`Approve and download ${String(result.requested.length)} pages from ${hosts.join(", ")}? [y/N] `);
  if (answer.trim().toLowerCase() !== "y") return;
  const by = decider(args);
  for (const request of [...result.requested]) {
    try {
      await app.decideApproval.approve(request.approvalId, by);
      const { chunks } = await app.pullDocs.execute(request.approvalId);
      result.requested.splice(result.requested.indexOf(request), 1);
      result.downloaded.push({ id: request.id, chunks });
    } catch (error) {
      result.failed.push({ id: request.id, error: errorMessage(error) });
    }
  }
}
