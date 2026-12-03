import type { Finding } from "../../../domain/interfaces/cleanup/Finding.js";
import type { FindingCategory } from "../../../domain/types/cleanup/FindingCategory.js";
import type { IProcessRunner } from "../../../ports/interfaces/process/IProcessRunner.js";
import type { ILinter } from "../../../ports/interfaces/quality/ILinter.js";
import { toolFailure } from "../../../shared/helpers/process/toolFailure.js";
import { hasDotnetProject } from "../../../shared/helpers/workspace/hasDotnetProject.js";
import { profilePath } from "../../../shared/helpers/workspace/profilePath.js";
import { MOUNT } from "../../constants/process/MOUNT.js";
import { parseMsbuildDiagnostic } from "../../helpers/findings/parseMsbuildDiagnostic.js";
import { workspaceRelative } from "../../helpers/findings/workspaceRelative.js";

/**
 * The "All" predefined configuration (learn.microsoft.com/dotnet/fundamentals/code-analysis/predefined-configurations),
 * forced from the command line so a repository cannot switch it off in its project files (ADR 0014). The aisdlc
 * profile's props file is imported into every project and adds its global analyzer config (every diagnostic a warning).
 */
const ALL_RULES = ["-p:AnalysisMode=All", "-p:AnalysisLevel=latest-all", "-p:EnforceCodeStyleInBuild=true",
  "-p:TreatWarningsAsErrors=false", "-p:RunAnalyzers=true", "-p:EnableNETAnalyzers=true",
  `-p:CustomBeforeMicrosoftCommonProps=${MOUNT}/${profilePath("dotnet", "aisdlc.props")}`];

/** Security rules: CA2100, CA21xx/CA23xx deserialization, CA3xxx and CA5xxx. */
function categoryOf(code: string): FindingCategory {
  if (/^CA(21|23|3|5)/.test(code)) return "security";
  if (code.startsWith("CS")) return "bug";
  return code.startsWith("IDE") ? "readability" : "maintainability";
}

/**
 * Roslyn analyzers through `dotnet build`, in the repository's own SDK runner without network (packages are
 * restored before). Errors are HIGH and warnings MEDIUM; both block. Suggestions stay hidden, like INFO.
 */
export class DotnetAnalyzerSource implements ILinter {
  readonly name = "roslyn";

  constructor(private readonly runner: IProcessRunner) {}

  appliesTo(workspace: string): boolean {
    return hasDotnetProject(workspace);
  }

  async collect(workspace: string): Promise<Finding[]> {
    const run = await this.runner.run("dotnet", ["build", "--no-restore", "-nologo", "-clp:NoSummary", ...ALL_RULES], workspace);
    const seen = new Set<string>();
    const findings: Finding[] = [];
    for (const line of run.stdout.split(/\r?\n/)) {
      const d = parseMsbuildDiagnostic(line);
      if (!d) continue;
      const key = `${d.file}:${String(d.line)}:${d.code}:${d.message}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        source: this.name,
        rule: d.code,
        category: categoryOf(d.code),
        severity: d.level === "error" ? "HIGH" : "MEDIUM",
        file: workspaceRelative(d.file, workspace),
        ...(d.line ? { line: d.line } : {}),
        message: d.message,
      });
    }
    // A failed build that reported nothing readable is a broken tool, not a clean repository.
    if (run.exitCode !== 0 && findings.length === 0) throw new Error(toolFailure("dotnet build", run.stderr || run.stdout));
    return findings;
  }
}
