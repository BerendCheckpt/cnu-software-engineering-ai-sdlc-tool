import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import { toProofKind } from "../../../domain/helpers/proof/toProofKind.js";
import { toProofLanguage } from "../../../domain/helpers/proof/toProofLanguage.js";
import type { ProofContent } from "../../../domain/interfaces/proof/ProofContent.js";
import type { IProofReader } from "../../../ports/interfaces/proof/IProofReader.js";
import { errorMessage } from "../../../shared/helpers/errors/errorMessage.js";

const FRONT_MATTER = z.object({
  id: z.string(),
  kind: z.string(),
  language: z.string(),
  title: z.string(),
  tags: z.array(z.string()).default([]),
  always: z.boolean().default(false),
}).strict();

const FENCE = "---";

/**
 * Proof files: Markdown with YAML front matter (`id`, `kind`, `language`, `title`, `tags`, `always`) and the proof as
 * the body. Every `*.md` under the folder except README.md, in name order. A file that does not parse stops the read
 * with its name, so an import never quietly leaves a proof out.
 */
export class MarkdownProofReader implements IProofReader {
  read(folder: string): ProofContent[] {
    if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new DomainError(`No proof folder ${folder}.`);
    return readdirSync(folder, { recursive: true, encoding: "utf8" })
      .filter((f) => f.toLowerCase().endsWith(".md") && path.basename(f).toLowerCase() !== "readme.md")
      .sort((a, b) => a.localeCompare(b))
      .map((f) => this.file(path.join(folder, f), f));
  }

  private file(file: string, name: string): ProofContent {
    try {
      const lines = readFileSync(file, "utf8").replace(/^\u{FEFF}/u, "").replaceAll("\r\n", "\n").split("\n");
      const end = lines[0] === FENCE ? lines.indexOf(FENCE, 1) : -1;
      if (end < 0) throw new Error("it does not start with front matter between --- lines");
      const meta = FRONT_MATTER.parse(parse(lines.slice(1, end).join("\n")));
      return {
        id: meta.id, kind: toProofKind(meta.kind), language: toProofLanguage(meta.language), title: meta.title,
        tags: meta.tags, always: meta.always, body: lines.slice(end + 1).join("\n"),
      };
    } catch (error) {
      throw new DomainError(`Proof file ${name}: ${errorMessage(error)}`);
    }
  }
}
