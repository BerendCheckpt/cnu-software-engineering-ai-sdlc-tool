import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { Finding } from "../../../domain/interfaces/cleanup/Finding.js";
import type { ILinter } from "../../../ports/interfaces/quality/ILinter.js";

const SKIPPED_FOLDERS = new Set([".git", ".aisdlc", ".venv", "node_modules", "bin", "obj", "dist", "coverage"]);

/** Severities that hide a diagnostic or make it a hint the build ignores; `default` may lower it again. */
const LOWERED = new Set(["none", "silent", "suggestion", "default"]);

const MAX_FILE_BYTES = 1_000_000;

const TYPE_IGNORE = /#\s*type:\s*ignore/;

/**
 * What a repository could do to weaken the aisdlc profile where the tools themselves cannot be overruled (ADR 0014):
 * an .editorconfig that lowers a severity, `<NoWarn>` in a project file, and suppressions in code (`#pragma warning
 * disable`, `[SuppressMessage]`, `# type: ignore`). ESLint and ruff need no check here: they run with the profile and
 * ignore inline disables. Each occurrence is a HIGH finding; a suppression is the engineer's decision, never the
 * agent's, so it shows up until the engineer takes it out.
 */
export class ProfileOverrideSource implements ILinter {
  readonly name = "profile";

  appliesTo(): boolean {
    return true;
  }

  collect(workspace: string): Promise<Finding[]> {
    const findings: Finding[] = [];
    for (const file of this.files(workspace)) {
      const relative = path.relative(workspace, file).replaceAll("\\", "/");
      const text = readFileSync(file, "utf8");
      const name = path.basename(file).toLowerCase();
      if (/\.(csproj|props|targets)$/.test(name)) {
        for (const { line, message } of this.noWarn(text)) findings.push(this.finding("aisdlc/nowarn", relative, line, message));
        continue;
      }
      const lines = text.split(/\r?\n/);
      const check = this.checkFor(name);
      lines.forEach((line, index) => {
        const problem = check?.(line);
        if (problem) findings.push(this.finding(problem.rule, relative, index + 1, problem.message));
      });
    }
    return Promise.resolve(findings);
  }

  private checkFor(name: string): ((line: string) => { rule: string; message: string } | undefined) | undefined {
    if (name === ".editorconfig" || name.endsWith(".globalconfig")) return (l) => this.loweredSeverity(l);
    if (name.endsWith(".cs")) return (l) => this.csharpSuppression(l);
    if (name.endsWith(".py")) {
      return (l) => (TYPE_IGNORE.test(l)
        ? { rule: "aisdlc/type-ignore", message: "A `# type: ignore` hides a mypy error; fix the type instead." }
        : undefined);
    }
    return undefined;
  }

  private loweredSeverity(line: string): { rule: string; message: string } | undefined {
    const text = line.trim();
    if (!text || text.startsWith("#") || text.startsWith(";")) return undefined;
    const equals = text.indexOf("=");
    if (equals < 0) return undefined;
    const key = text.slice(0, equals).trim().toLowerCase();
    const value = (text.slice(equals + 1).split(/[#;]/)[0] ?? "").trim().toLowerCase();
    const isSeverity = (key.startsWith("dotnet_diagnostic.") || key.startsWith("dotnet_analyzer_diagnostic"))
      && key.endsWith(".severity");
    if (!isSeverity || !LOWERED.has(value)) return undefined;
    return { rule: "aisdlc/severity-lowered", message: `${key} = ${value} lowers an analyzer below the aisdlc profile (warning).` };
  }

  /** Every `<NoWarn …>…</NoWarn>` in a project file, with attributes (`Condition`) or over several lines. */
  private noWarn(text: string): { line: number; message: string }[] {
    const found: { line: number; message: string }[] = [];
    let from = 0;
    for (;;) {
      const open = text.indexOf("<NoWarn", from);
      if (open < 0) return found;
      const tagEnd = text.indexOf(">", open);
      const close = text.indexOf("</NoWarn>", tagEnd);
      from = open + "<NoWarn".length;
      const next = text[from] ?? "";
      if (tagEnd < 0 || close < 0 || (next !== ">" && next.trim() !== "")) continue;
      const codes = text.slice(tagEnd + 1, close).replaceAll("$(NoWarn)", "").split(/[;,\s]+/).filter(Boolean);
      if (!codes.length) continue;
      const line = text.slice(0, open).split("\n").length;
      found.push({ line, message: `<NoWarn> hides ${codes.join(", ")}; fix the code instead.` });
    }
  }

  private csharpSuppression(line: string): { rule: string; message: string } | undefined {
    const text = line.trim();
    // A comment that mentions a suppression is not one.
    if (text.startsWith("//") || text.startsWith("*") || text.startsWith("/*")) return undefined;
    if (text.startsWith("#pragma warning disable")) {
      return { rule: "aisdlc/pragma-suppression", message: "`#pragma warning disable` hides an analyzer; fix the code instead." };
    }
    if (text.includes("SuppressMessage(") || text.includes("SuppressMessageAttribute(")) {
      return { rule: "aisdlc/suppress-message", message: "[SuppressMessage] hides an analyzer; fix the code instead." };
    }
    return undefined;
  }

  private finding(rule: string, file: string, line: number, message: string): Finding {
    return { source: this.name, rule, category: "maintainability", severity: "HIGH", file, line, message };
  }

  private files(folder: string): string[] {
    return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) return SKIPPED_FOLDERS.has(entry.name) ? [] : this.files(full);
      return entry.isFile() && statSync(full).size <= MAX_FILE_BYTES ? [full] : [];
    });
  }
}
