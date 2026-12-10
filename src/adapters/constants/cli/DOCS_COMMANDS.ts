import { TextRenderer } from "../../classes/render/TextRenderer.js";
import type { CliCommand } from "../../interfaces/cli/CliCommand.js";

const renderer = new TextRenderer();

/** The local copy of the official documentation. */
export const DOCS_COMMANDS: CliCommand[] = [
  {
    name: "docs",
    usage: "docs list | docs request <id...> | docs request --all | docs search \"<q>\" [--language l] [--framework f [--version v]] | docs reindex",
    run: async (app, args) => {
      const [action, ...rest] = args.positionals;
      if (action === "list") {
        const lines: string[] = [];
        for (const s of app.sources.all()) {
          lines.push(`${await app.hasDocs(s.id) ? "[x]" : "[ ]"} ${s.id} (${s.framework} ${s.version})`);
        }
        return lines.join("\n");
      }
      if (action === "request") {
        const ids = args.options.all !== undefined ? app.sources.all().map((s) => s.id) : rest;
        const lines: string[] = [];
        for (const id of ids) {
          const result = await app.requestDocs.execute(id, "requested by an engineer");
          lines.push(result.kind === "requested" ? renderer.approval(result.approval) : `${id}: ${result.kind}`);
        }
        return lines.join("\n");
      }
      if (action === "search") {
        const { framework, version, language } = args.options;
        return renderer.chunks(await app.searchDocs.execute(rest.join(" "), {
          ...(framework ? { framework } : {}), ...(version ? { version } : {}), ...(language ? { language } : {}),
        }));
      }
      if (action === "reindex") {
        const { reindexed, notArchived, failed } = await app.reindexDocs.execute();
        return [
          ...reindexed.map((r) => `${r.id}: ${String(r.chunks)} sections`),
          ...notArchived.map((id) => `${id}: not archived, download it again to change its sections`),
          ...failed.map((f) => `${f.id}: failed: ${f.error}`),
        ].join("\n") || "No downloaded docs to reindex.";
      }
      throw new Error("Use: docs list | docs request | docs search | docs reindex");
    },
  },
];
