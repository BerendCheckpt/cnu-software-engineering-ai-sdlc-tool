import { existsSync } from "node:fs";
import path from "node:path";
import type { Finding } from "../../../domain/interfaces/cleanup/Finding.js";
import type { FindingCategory } from "../../../domain/types/cleanup/FindingCategory.js";
import type { IProcessRunner } from "../../../ports/interfaces/process/IProcessRunner.js";
import type { ILinter } from "../../../ports/interfaces/quality/ILinter.js";
import { toolFailure } from "../../../shared/helpers/process/toolFailure.js";
import { workspaceRelative } from "../../helpers/findings/workspaceRelative.js";

const PYTHON_PROJECT_FILES = ["pyproject.toml", "setup.py", "setup.cfg", "requirements.txt"];

interface RuffDiagnostic { code: string | null; message: string; filename: string; location?: { row: number } }

/**
 * Flake8-bandit (S) is security; pyflakes (F), bugbear (B) and pylint errors (PLE) are bugs. The prefix is matched up
 * to the digits, so SIM, SLF, FBT, FURB or BLE are not mistaken for S, F or B.
 */
function categoryOf(code: string | null): FindingCategory {
  if (!code) return "bug";
  const digit = code.search(/\d/);
  const prefix = digit > 0 ? code.slice(0, digit) : code;
  if (prefix === "S") return "security";
  return ["F", "B", "PLE"].includes(prefix) ? "bug" : "maintainability";
}

/**
 * File-mode rules cannot be judged here: on a Windows host every file reaches the Linux container through the bind
 * mount with the executable bit set, so EXE002 ("executable without a shebang") would fire on every file.
 */
const FILE_MODE_RULES = "EXE002";

/**
 * ruff with every rule selected (`--select ALL`, ADR 0014), in the Python runner without network. The repository's
 * own ignores still apply; step 4's profile check reports those. Every diagnostic is HIGH.
 */
export class RuffSource implements ILinter {
  readonly name = "ruff";

  constructor(private readonly runner: IProcessRunner) {}

  appliesTo(workspace: string): boolean {
    return PYTHON_PROJECT_FILES.some((f) => existsSync(path.join(workspace, f)));
  }

  async collect(workspace: string): Promise<Finding[]> {
    const run = await this.runner.run("ruff",
      ["check", "--select", "ALL", "--extend-ignore", FILE_MODE_RULES, "--output-format", "json", "."], workspace);
    // 0: clean, 1: findings, 2: error.
    if (run.exitCode > 1 || !run.stdout.trim().startsWith("[")) throw new Error(toolFailure("ruff", run.stderr || run.stdout));
    return (JSON.parse(run.stdout) as RuffDiagnostic[]).map((d): Finding => ({
      source: this.name,
      rule: d.code ?? "syntax-error",
      category: categoryOf(d.code),
      severity: "HIGH",
      file: workspaceRelative(d.filename, workspace),
      ...(d.location?.row ? { line: d.location.row } : {}),
      message: d.message,
    }));
  }
}
