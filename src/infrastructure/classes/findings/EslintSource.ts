import { existsSync } from "node:fs";
import path from "node:path";
import type { Finding } from "../../../domain/interfaces/cleanup/Finding.js";
import type { IProcessRunner } from "../../../ports/interfaces/process/IProcessRunner.js";
import type { ILinter } from "../../../ports/interfaces/quality/ILinter.js";
import { toolFailure } from "../../../shared/helpers/process/toolFailure.js";
import { workspaceRelative } from "../../helpers/findings/workspaceRelative.js";

const CONFIG_FILES = ["eslint.config.js", "eslint.config.mjs", "eslint.config.cjs", "eslint.config.ts",
  "eslint.config.mts", "eslint.config.cts"];

const SECURITY_RULES = new Set(["no-eval", "no-implied-eval", "no-new-func", "no-script-url",
  "@typescript-eslint/no-implied-eval"]);

interface EslintMessage { ruleId: string | null; message: string; line?: number }
interface EslintFile { filePath: string; messages: EslintMessage[] }

/**
 * ESLint with the repository's own flat config and packages, in the Node runner without network (`--no-install`, so
 * nothing is downloaded). Every message is HIGH, warnings included (ADR 0014). A JavaScript or TypeScript
 * repository without a flat config gets one blocking finding: ESLint cannot be made strict from the command line.
 */
export class EslintSource implements ILinter {
  readonly name = "eslint";

  constructor(private readonly runner: IProcessRunner) {}

  appliesTo(workspace: string): boolean {
    return existsSync(path.join(workspace, "package.json"));
  }

  async collect(workspace: string): Promise<Finding[]> {
    if (!CONFIG_FILES.some((f) => existsSync(path.join(workspace, f)))) {
      return [{
        source: this.name, rule: "aisdlc/eslint-config-missing", category: "maintainability", severity: "HIGH",
        file: "package.json", message: "No ESLint flat config (eslint.config.*): add the aisdlc TypeScript profile.",
      }];
    }
    const run = await this.runner.run("npx", ["--no-install", "eslint", ".", "--format", "json"], workspace);
    // 0: clean, 1: findings, 2: configuration or crash. Anything unreadable fails, so findings never look fixed.
    if (run.exitCode > 1 || !run.stdout.trim().startsWith("[")) throw new Error(toolFailure("eslint", run.stderr || run.stdout));
    return (JSON.parse(run.stdout) as EslintFile[]).flatMap((file) => file.messages.map((m): Finding => ({
      source: this.name,
      rule: m.ruleId ?? "parse-error",
      category: m.ruleId && (SECURITY_RULES.has(m.ruleId) || m.ruleId.startsWith("security/")) ? "security" : "maintainability",
      severity: "HIGH",
      file: workspaceRelative(file.filePath, workspace),
      ...(m.line ? { line: m.line } : {}),
      message: m.message,
    })));
  }
}
