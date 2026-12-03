import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DotnetAnalyzerSource } from "../src/infrastructure/classes/findings/DotnetAnalyzerSource.js";
import { EslintSource } from "../src/infrastructure/classes/findings/EslintSource.js";
import { MypySource } from "../src/infrastructure/classes/findings/MypySource.js";
import { RuffSource } from "../src/infrastructure/classes/findings/RuffSource.js";
import { parseMsbuildDiagnostic } from "../src/infrastructure/helpers/findings/parseMsbuildDiagnostic.js";
import { workspaceRelative } from "../src/infrastructure/helpers/findings/workspaceRelative.js";
import type { IProcessRunner } from "../src/ports/interfaces/process/IProcessRunner.js";
import type { ProcessResult } from "../src/ports/interfaces/process/ProcessResult.js";
import { defined, tempDir } from "./helpers.js";

/** Stands in for a linter container: records every call and answers with a canned result. */
class FakeRunner implements IProcessRunner {
  calls: { command: string; args: string[]; cwd: string }[] = [];
  constructor(private readonly answer: Partial<ProcessResult> = {}) {}
  run(command: string, args: string[], cwd: string): Promise<ProcessResult> {
    this.calls.push({ command, args, cwd });
    return Promise.resolve({ exitCode: 0, stdout: "", stderr: "", ...this.answer });
  }
}

const workspaceWith = (...files: string[]): string => {
  const dir = tempDir();
  for (const file of files) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), "");
  }
  return dir;
};

describe("parseMsbuildDiagnostic", () => {
  it("reads an analyzer warning with location, code, message and no project suffix", () => {
    expect(parseMsbuildDiagnostic("  /work/src/A.cs(12,5): warning CA1822: Member 'X' does not access instance data [/work/src/A.csproj]  "))
      .toEqual({ file: "/work/src/A.cs", line: 12, level: "warning", code: "CA1822", message: "Member 'X' does not access instance data" });
  });

  it("reads a compiler error without a location", () => {
    expect(parseMsbuildDiagnostic("CSC : error CS5001: Program does not contain a static 'Main' method suitable for an entry point"))
      .toEqual({ file: "", level: "error", code: "CS5001", message: "Program does not contain a static 'Main' method suitable for an entry point" });
  });

  it("gives undefined for lines that are not diagnostics", () => {
    for (const line of ["", "  Restored /work/src/A.csproj (in 120 ms).", "Build succeeded.", "    0 Warning(s)",
      ": error CS1: starts with the level", "A.cs(1,1): warning nocolon"]) {
      expect(parseMsbuildDiagnostic(line)).toBeUndefined();
    }
  });

  it("takes the first level marker, so ': error ' later in the message stays part of the message", () => {
    expect(parseMsbuildDiagnostic("src/B.cs(3,1): warning CA2000: Call Dispose: error handling is missing [B.csproj]"))
      .toEqual({ file: "src/B.cs", line: 3, level: "warning", code: "CA2000", message: "Call Dispose: error handling is missing" });
  });

  it("keeps a bracket that is not at the end, and drops a line number of 0", () => {
    expect(parseMsbuildDiagnostic("C.cs(0,0): error CS0246: The type 'List[T]' was not found"))
      .toEqual({ file: "C.cs", level: "error", code: "CS0246", message: "The type 'List[T]' was not found" });
  });

  it("stays fast on a very long hostile line", () => {
    const hostile = [
      `x${": warning ".repeat(100_000)}`,
      `${"(".repeat(200_000)}): error ${"a: ".repeat(100_000)}`,
      `${"a".repeat(500_000)}: error CS1: ${" [".repeat(100_000)}]`,
    ];
    const started = performance.now();
    for (const line of hostile) parseMsbuildDiagnostic(line);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("workspaceRelative", () => {
  const workspace = path.join(tempDir(), "ws");

  it("makes container, host and relative paths forward-slash paths inside the workspace", () => {
    expect(workspaceRelative("/work/src/a.ts", workspace)).toBe("src/a.ts");
    expect(workspaceRelative("/work", workspace)).toBe("");
    expect(workspaceRelative(path.join(workspace, "src", "b.ts"), workspace)).toBe("src/b.ts");
    expect(workspaceRelative("src\\c.ts", workspace)).toBe("src/c.ts");
    expect(workspaceRelative("src/d.ts", workspace)).toBe("src/d.ts");
  });

  it("does not mistake a folder that only starts with /work for the mount", () => {
    expect(workspaceRelative("/workbench/a.ts", workspace)).not.toBe("bench/a.ts");
  });
});

describe("EslintSource", () => {
  const eslintOutput = (workspace: string) => JSON.stringify([
    { filePath: "/work/src/a.ts", messages: [
      { ruleId: "no-unused-vars", severity: 1, message: "'x' is defined but never used.", line: 3 },
      { ruleId: "no-eval", severity: 2, message: "eval can be harmful.", line: 4 },
      { ruleId: "security/detect-object-injection", severity: 2, message: "Generic object injection sink", line: 5 },
      { ruleId: "@typescript-eslint/no-implied-eval", severity: 2, message: "Implied eval.", line: 6 },
    ] },
    { filePath: path.join(workspace, "src", "b.ts"), messages: [{ ruleId: null, severity: 2, message: "Parsing error: ';' expected." }] },
    { filePath: "/work/src/clean.ts", messages: [] },
  ]);

  it("applies to a folder with package.json only", () => {
    const eslint = new EslintSource(new FakeRunner());
    expect(eslint.appliesTo(workspaceWith("package.json"))).toBe(true);
    expect(eslint.appliesTo(workspaceWith("pyproject.toml"))).toBe(false);
  });

  it("reports a missing flat config as one HIGH finding without running ESLint", async () => {
    const runner = new FakeRunner();
    const findings = await new EslintSource(runner).collect(workspaceWith("package.json", ".eslintrc.json"));
    expect(findings).toEqual([expect.objectContaining({
      source: "eslint", rule: "aisdlc/eslint-config-missing", severity: "HIGH", file: "package.json",
    })]);
    expect(runner.calls).toEqual([]);
  });

  it("runs the repository's own ESLint without installing, and makes every message HIGH", async () => {
    const workspace = workspaceWith("package.json", "eslint.config.mjs");
    const runner = new FakeRunner({ exitCode: 1, stdout: eslintOutput(workspace) });
    const findings = await new EslintSource(runner).collect(workspace);

    const call = defined(runner.calls[0], "eslint call");
    expect([call.command, call.cwd]).toEqual(["npx", workspace]);
    expect(call.args).toContain("--no-install");
    expect(call.args).toEqual(expect.arrayContaining(["eslint", "--format", "json"]));
    expect(findings.map((f) => [f.rule, f.category, f.severity, f.file, f.line])).toEqual([
      ["no-unused-vars", "maintainability", "HIGH", "src/a.ts", 3],
      ["no-eval", "security", "HIGH", "src/a.ts", 4],
      ["security/detect-object-injection", "security", "HIGH", "src/a.ts", 5],
      ["@typescript-eslint/no-implied-eval", "security", "HIGH", "src/a.ts", 6],
      ["parse-error", "maintainability", "HIGH", "src/b.ts", undefined],
    ]);
    expect(findings.every((f) => f.source === "eslint")).toBe(true);
    expect(defined(findings[4]).line).toBeUndefined();
    expect("line" in defined(findings[4])).toBe(false);
  });

  it("returns nothing for a clean run", async () => {
    const workspace = workspaceWith("package.json", "eslint.config.js");
    expect(await new EslintSource(new FakeRunner({ stdout: "[]" })).collect(workspace)).toEqual([]);
  });

  it("throws on a crash (exit 2) or output that is not JSON, so findings never look fixed", async () => {
    const workspace = workspaceWith("package.json", "eslint.config.ts");
    await expect(new EslintSource(new FakeRunner({ exitCode: 2, stdout: "[]", stderr: "Oops! Something went wrong!" }))
      .collect(workspace)).rejects.toThrow(/eslint failed: Oops!/);
    await expect(new EslintSource(new FakeRunner({ exitCode: 1, stdout: "npx: command not found" })).collect(workspace))
      .rejects.toThrow(/eslint failed: npx: command not found/);
  });
});

describe("RuffSource", () => {
  const ruffOutput = JSON.stringify([
    { code: "S105", message: "Possible hardcoded password", filename: "/work/app/a.py", location: { row: 2, column: 1 } },
    { code: null, message: "SyntaxError: Expected an expression", filename: "/work/app/b.py", location: { row: 1, column: 5 } },
    { code: "F401", message: "`os` imported but unused", filename: "/work/app/c.py", location: { row: 1, column: 8 } },
    { code: "B006", message: "Do not use mutable data structures for argument defaults", filename: "/work/app/c.py", location: { row: 4 } },
    { code: "PLE0101", message: "Explicit return in `__init__`", filename: "/work/app/c.py", location: { row: 9 } },
    { code: "E501", message: "Line too long (120 > 88)", filename: "/work/app/c.py" },
  ]);

  it("applies to Python projects", () => {
    const ruff = new RuffSource(new FakeRunner());
    expect(["pyproject.toml", "setup.py", "setup.cfg", "requirements.txt"].map((f) => ruff.appliesTo(workspaceWith(f))))
      .toEqual([true, true, true, true]);
    expect(ruff.appliesTo(workspaceWith("package.json"))).toBe(false);
  });

  it("selects every rule and maps codes to categories, every diagnostic HIGH", async () => {
    const workspace = workspaceWith("pyproject.toml");
    const runner = new FakeRunner({ exitCode: 1, stdout: ruffOutput });
    const findings = await new RuffSource(runner).collect(workspace);

    const call = defined(runner.calls[0], "ruff call");
    expect(call.command).toBe("ruff");
    expect(call.args).toEqual(["check", "--select", "ALL", "--extend-ignore", "EXE002", "--output-format", "json", "."]);
    expect(call.cwd).toBe(workspace);
    expect(findings.map((f) => [f.rule, f.category, f.severity, f.file, f.line])).toEqual([
      ["S105", "security", "HIGH", "app/a.py", 2],
      ["syntax-error", "bug", "HIGH", "app/b.py", 1],
      ["F401", "bug", "HIGH", "app/c.py", 1],
      ["B006", "bug", "HIGH", "app/c.py", 4],
      ["PLE0101", "bug", "HIGH", "app/c.py", 9],
      ["E501", "maintainability", "HIGH", "app/c.py", undefined],
    ]);
  });

  it("matches rule prefixes up to the digits, so SIM, FBT, FURB and BLE are not security or bugs", async () => {
    const codes = ["SIM102", "SLF001", "FBT001", "FURB101", "BLE001", "S608", "F841"];
    const stdout = JSON.stringify(codes.map((code) => ({ code, message: code, filename: "/work/app/a.py", location: { row: 1 } })));
    const findings = await new RuffSource(new FakeRunner({ exitCode: 1, stdout })).collect(workspaceWith("pyproject.toml"));
    expect(findings.map((f) => [f.rule, f.category])).toEqual([
      ["SIM102", "maintainability"], ["SLF001", "maintainability"], ["FBT001", "maintainability"],
      ["FURB101", "maintainability"], ["BLE001", "maintainability"], ["S608", "security"], ["F841", "bug"],
    ]);
  });

  it("throws on exit 2 or output that is not JSON", async () => {
    const workspace = workspaceWith("pyproject.toml");
    await expect(new RuffSource(new FakeRunner({ exitCode: 2, stdout: "[]", stderr: "error: invalid pyproject.toml" }))
      .collect(workspace)).rejects.toThrow(/ruff failed: error: invalid pyproject.toml/);
    await expect(new RuffSource(new FakeRunner({ exitCode: 0, stdout: "All checks passed!" })).collect(workspace))
      .rejects.toThrow(/ruff failed/);
  });
});

describe("MypySource", () => {
  const mypyOutput = [
    JSON.stringify({ file: "/work/app/a.py", line: 3, column: 0, message: "Function is missing a type annotation", hint: null,
      code: "no-untyped-def", severity: "error" }),
    JSON.stringify({ file: "/work/app/a.py", line: 3, column: 0, message: "Use \"-> None\" if function does not return a value",
      hint: null, code: null, severity: "note" }),
    JSON.stringify({ file: "app/b.py", message: "Module has no attribute", code: "attr-defined", severity: "error" }),
    "not json, just a stray line",
  ].join("\r\n");

  it("runs strict without --python-executable when there is no .venv, errors HIGH and notes INFO", async () => {
    const workspace = workspaceWith("pyproject.toml");
    const runner = new FakeRunner({ exitCode: 1, stdout: mypyOutput });
    const findings = await new MypySource(runner).collect(workspace);

    const call = defined(runner.calls[0], "mypy call");
    expect(call.command).toBe("mypy");
    expect(call.args).toContain("--strict");
    expect(call.args).not.toContain("--python-executable");
    expect(findings.map((f) => [f.rule, f.category, f.severity, f.file, f.line])).toEqual([
      ["no-untyped-def", "bug", "HIGH", "app/a.py", 3],
      ["misc", "bug", "INFO", "app/a.py", 3],
      ["attr-defined", "bug", "HIGH", "app/b.py", undefined],
    ]);
  });

  it("points mypy at the restored .venv when it exists", async () => {
    const workspace = workspaceWith("pyproject.toml", ".venv/bin/python");
    const runner = new FakeRunner();
    expect(await new MypySource(runner).collect(workspace)).toEqual([]);
    const args = defined(runner.calls[0], "mypy call").args;
    expect(args.slice(args.indexOf("--python-executable"), args.indexOf("--python-executable") + 2))
      .toEqual(["--python-executable", ".venv/bin/python"]);
  });

  it("throws on exit 2", async () => {
    await expect(new MypySource(new FakeRunner({ exitCode: 2, stderr: "mypy: error: unrecognized arguments" }))
      .collect(workspaceWith("pyproject.toml"))).rejects.toThrow(/mypy failed: mypy: error: unrecognized arguments/);
  });
});

describe("DotnetAnalyzerSource", () => {
  const buildOutput = [
    "  Determining projects to restore...",
    "/work/src/A.cs(12,5): warning CA1822: Member 'X' does not access instance data [/work/src/A.csproj]",
    "/work/src/A.cs(12,5): warning CA1822: Member 'X' does not access instance data [/work/src/A.csproj]",
    "/work/src/A.cs(20,9): warning CA5350: Do not use weak cryptographic algorithms [/work/src/A.csproj]",
    "/work/src/A.cs(30,1): error CS8602: Dereference of a possibly null reference. [/work/src/A.csproj]",
    "/work/src/B.cs(1,1): warning IDE0005: Using directive is unnecessary. [/work/src/A.csproj]",
    "CSC : error CS5001: Program does not contain a static 'Main' method [/work/src/A.csproj]",
    "    1 Warning(s)",
  ].join("\n");

  it("applies to a folder with a solution or project file", () => {
    const roslyn = new DotnetAnalyzerSource(new FakeRunner());
    expect(roslyn.appliesTo(workspaceWith("Shop.slnx"))).toBe(true);
    expect(roslyn.appliesTo(workspaceWith("Shop.csproj"))).toBe(true);
    expect(roslyn.appliesTo(workspaceWith("package.json"))).toBe(false);
  });

  it("forces every analyzer from the command line, dedupes lines, errors HIGH and warnings MEDIUM", async () => {
    const workspace = workspaceWith("Shop.csproj");
    const runner = new FakeRunner({ exitCode: 1, stdout: buildOutput });
    const findings = await new DotnetAnalyzerSource(runner).collect(workspace);

    const call = defined(runner.calls[0], "dotnet call");
    expect(call.command).toBe("dotnet");
    expect(call.args).toEqual(expect.arrayContaining(["build", "--no-restore", "-p:AnalysisMode=All",
      "-p:AnalysisLevel=latest-all", "-p:EnforceCodeStyleInBuild=true", "-p:TreatWarningsAsErrors=false"]));
    expect(findings.map((f) => [f.source, f.rule, f.category, f.severity, f.file, f.line])).toEqual([
      ["roslyn", "CA1822", "maintainability", "MEDIUM", "src/A.cs", 12],
      ["roslyn", "CA5350", "security", "MEDIUM", "src/A.cs", 20],
      ["roslyn", "CS8602", "bug", "HIGH", "src/A.cs", 30],
      ["roslyn", "IDE0005", "readability", "MEDIUM", "src/B.cs", 1],
      ["roslyn", "CS5001", "bug", "HIGH", "", undefined],
    ]);
  });

  it("throws when the build failed without a readable diagnostic, and returns nothing for a clean build", async () => {
    const workspace = workspaceWith("Shop.csproj");
    await expect(new DotnetAnalyzerSource(new FakeRunner({ exitCode: 1, stdout: "MSBUILD : something broke" })).collect(workspace))
      .rejects.toThrow(/dotnet build failed: MSBUILD : something broke/);
    expect(await new DotnetAnalyzerSource(new FakeRunner({ stdout: "Build succeeded." })).collect(workspace)).toEqual([]);
  });
});
