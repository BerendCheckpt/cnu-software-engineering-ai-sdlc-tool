import path from "node:path";
import type { ProfileChange } from "../../../application/interfaces/quality/ProfileChange.js";
import { parseCleanupLevel } from "../../../domain/helpers/cleanup/parseCleanupLevel.js";
import { QualityRenderer } from "../../classes/render/QualityRenderer.js";
import type { CliCommand } from "../../interfaces/cli/CliCommand.js";

const USAGE = "quality check [<folder>] [--severity verbose|medium|high] | quality profile diff [<folder>] | " +
  "quality profile apply [<folder>]";

const renderer = new QualityRenderer();

const MARKS: Record<ProfileChange["status"], string> = { missing: "-", added: "+", same: "=", differs: "!" };

function describe(changes: ProfileChange[], applied: boolean): string {
  const lines = changes.map((c) => {
    const what = c.kind === "file" ? c.name : `devDependency ${c.name}@${c.version ?? ""}`;
    const note = c.status === "differs" ? " (differs from the profile; kept as it is)" : "";
    return `${MARKS[c.status]} ${c.language}: ${what} ${c.status}${note}`;
  });
  if (applied && changes.some((c) => c.kind === "devDependency" && c.status === "added")) {
    lines.push("", "package.json changed: run npm install to update package-lock.json.");
  }
  if (!applied && changes.some((c) => c.status === "missing")) lines.push("", "Run aisdlc quality profile apply to add what is missing.");
  return lines.join("\n");
}

/** Zero-tolerance code analysis (ADR 0014): the check, and the linter profiles developers manage in aisdlc. */
export const QUALITY_COMMANDS: CliCommand[] = [
  {
    name: "quality",
    usage: `${USAGE}   linters, then SonarQube (exit code 1 when the gate fails); the aisdlc linter profiles`,
    run: async (app, args) => {
      const [action, ...rest] = args.positionals;
      if (action === "check") {
        const result = await app.qualityCheck.execute(path.resolve(rest[0] ?? process.cwd()),
          parseCleanupLevel(args.options.severity));
        return { text: renderer.result(result), exitCode: result.verdict.passed ? 0 : 1 };
      }
      if (action === "profile" && (rest[0] === "diff" || rest[0] === "apply")) {
        const repository = path.resolve(rest[1] ?? process.cwd());
        const apply = rest[0] === "apply";
        return describe(apply ? app.applyProfiles.execute(repository) : app.applyProfiles.diff(repository), apply);
      }
      throw new Error(`Use: ${USAGE}`);
    },
  },
];
