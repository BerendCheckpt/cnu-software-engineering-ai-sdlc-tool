import { existsSync } from "node:fs";
import path from "node:path";
import type { Finding } from "../../../domain/interfaces/cleanup/Finding.js";
import type { IProcessRunner } from "../../../ports/interfaces/process/IProcessRunner.js";
import type { ILinter } from "../../../ports/interfaces/quality/ILinter.js";
import { toolFailure } from "../../../shared/helpers/process/toolFailure.js";
import { profilePath } from "../../../shared/helpers/workspace/profilePath.js";
import { workspaceRelative } from "../../helpers/findings/workspaceRelative.js";

const PYTHON_PROJECT_FILES = ["pyproject.toml", "setup.py", "setup.cfg", "requirements.txt"];

interface MypyMessage { file: string; line?: number; message: string; code: string | null; severity: string }

/**
 * mypy with the aisdlc profile, in strict mode (ADR 0014), in the Python runner without network. The repository's own
 * mypy settings are not read. `# type: ignore` comments are reported by ProfileOverrideSource. With a `.venv` restored by `uv sync`, the
 * repository's own packages resolve. Errors are HIGH; notes are INFO and never block.
 */
export class MypySource implements ILinter {
  readonly name = "mypy";

  constructor(private readonly runner: IProcessRunner) {}

  appliesTo(workspace: string): boolean {
    return PYTHON_PROJECT_FILES.some((f) => existsSync(path.join(workspace, f)));
  }

  async collect(workspace: string): Promise<Finding[]> {
    const venv = existsSync(path.join(workspace, ".venv", "bin", "python"));
    const run = await this.runner.run("mypy", [
      "--config-file", profilePath("python", "mypy.ini"), "--strict", "--output", "json", "--no-error-summary",
      ...(venv ? ["--python-executable", ".venv/bin/python"] : []), ".",
    ], workspace);
    // 0: clean, 1: type errors, 2: crash or bad usage.
    if (run.exitCode > 1) throw new Error(toolFailure("mypy", run.stderr || run.stdout));
    return run.stdout.split(/\r?\n/).filter((line) => line.startsWith("{")).map((line) => {
      const m = JSON.parse(line) as MypyMessage;
      return {
        source: this.name,
        rule: m.code ?? "misc",
        category: "bug",
        severity: m.severity === "error" ? "HIGH" : "INFO",
        file: workspaceRelative(m.file, workspace),
        ...(m.line ? { line: m.line } : {}),
        message: m.message,
      };
    });
  }
}
