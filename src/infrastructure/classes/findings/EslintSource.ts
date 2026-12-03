import { existsSync } from "node:fs";
import path from "node:path";
import type { Finding } from "../../../domain/interfaces/cleanup/Finding.js";
import type { IProcessRunner } from "../../../ports/interfaces/process/IProcessRunner.js";
import type { ILinter } from "../../../ports/interfaces/quality/ILinter.js";
import { toolFailure } from "../../../shared/helpers/process/toolFailure.js";
import { profilePath } from "../../../shared/helpers/workspace/profilePath.js";
import { workspaceRelative } from "../../helpers/findings/workspaceRelative.js";

const CONFIG_FILES = ["eslint.config.js", "eslint.config.mjs", "eslint.config.cjs", "eslint.config.ts",
  "eslint.config.mts", "eslint.config.cts"];

const SECURITY_RULES = new Set(["no-eval", "no-implied-eval", "no-new-func", "no-script-url",
  "@typescript-eslint/no-implied-eval"]);

interface EslintMessage { ruleId: string | null; message: string; line?: number }
interface EslintFile { filePath: string; messages: EslintMessage[] }

/**
 * ESLint in the Node runner without network (`--no-install`, so nothing is downloaded), always with the aisdlc
 * profile and also with the repository's own flat config when it has one; the findings are combined, so a repository
 * can add rules but never switch one off (ADR 0014). `--no-inline-config` ignores eslint-disable comments. Every
 * message is HIGH, warnings included.
 */
export class EslintSource implements ILinter {
  readonly name = "eslint";

  /** `packages`: what the profile needs in node_modules, from the profile's devDependencies. */
  constructor(private readonly runner: IProcessRunner, private readonly packages: readonly string[]) {}

  appliesTo(workspace: string): boolean {
    return existsSync(path.join(workspace, "package.json"));
  }

  async collect(workspace: string): Promise<Finding[]> {
    const missing = this.packages.filter((p) => !existsSync(path.join(workspace, "node_modules", p, "package.json")));
    if (missing.length) {
      return [{
        source: this.name, rule: "aisdlc/eslint-packages-missing", category: "maintainability", severity: "HIGH",
        file: "package.json",
        message: `The aisdlc profile needs the devDependencies ${missing.join(", ")}: run aisdlc quality profile apply, then npm install.`,
      }];
    }
    const findings = await this.lint(workspace, ["--config", profilePath("typescript", "eslint.config.mjs")]);
    if (CONFIG_FILES.some((f) => existsSync(path.join(workspace, f)))) findings.push(...await this.lint(workspace, []));
    const seen = new Set<string>();
    return findings.filter((f) => {
      const key = `${f.file}:${String(f.line)}:${f.rule}:${f.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private async lint(workspace: string, config: string[]): Promise<Finding[]> {
    const run = await this.runner.run("npx",
      ["--no-install", "eslint", ".", "--format", "json", "--no-inline-config", ...config], workspace);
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
