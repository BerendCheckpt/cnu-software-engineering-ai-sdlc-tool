import path from "node:path";
import { QualityRenderer } from "../../classes/render/QualityRenderer.js";
import type { CliCommand } from "../../interfaces/cli/CliCommand.js";

const USAGE = "quality check [<folder>]";

const renderer = new QualityRenderer();

/** Zero-tolerance code analysis (ADR 0014): linters first, then SonarQube, on the working tree as it is now. */
export const QUALITY_COMMANDS: CliCommand[] = [
  {
    name: "quality",
    usage: `${USAGE}   linters, then SonarQube; exit code 1 when the gate fails`,
    run: async (app, args) => {
      if (args.positionals[0] !== "check") throw new Error(`Use: ${USAGE}`);
      const result = await app.qualityCheck.execute(path.resolve(args.positionals[1] ?? process.cwd()));
      return { text: renderer.result(result), exitCode: result.verdict.passed ? 0 : 1 };
    },
  },
];
