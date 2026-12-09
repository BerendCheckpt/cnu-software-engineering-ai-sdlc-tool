import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appPaths, createApp } from "../src/adapters/composition.js";
import { dispatch } from "../src/adapters/helpers/cli/dispatch.js";
import { parse } from "../src/adapters/helpers/cli/parse.js";
import type { App } from "../src/adapters/types/composition/App.js";
import { ApplyProfiles } from "../src/application/classes/quality/ApplyProfiles.js";
import { RunQualityCheck } from "../src/application/classes/quality/RunQualityCheck.js";
import { DomainError } from "../src/domain/classes/errors/DomainError.js";
import { QualityGate } from "../src/domain/classes/quality/QualityGate.js";
import { QualityPolicy } from "../src/domain/classes/quality/QualityPolicy.js";
import type { QualityProfile } from "../src/domain/interfaces/quality/QualityProfile.js";
import { EslintSource } from "../src/infrastructure/classes/findings/EslintSource.js";
import { ProfileOverrideSource } from "../src/infrastructure/classes/findings/ProfileOverrideSource.js";
import { FileProfileSource } from "../src/infrastructure/classes/quality/FileProfileSource.js";
import type { IProcessRunner } from "../src/ports/interfaces/process/IProcessRunner.js";
import type { ProcessResult } from "../src/ports/interfaces/process/ProcessResult.js";
import type { IProfileSource } from "../src/ports/interfaces/quality/IProfileSource.js";
import type { IQualityRunFactory } from "../src/ports/interfaces/quality/IQualityRunFactory.js";
import type { IWorkspaceSnapshot } from "../src/ports/interfaces/workspace/IWorkspaceSnapshot.js";
import { detectLanguages } from "../src/shared/helpers/workspace/detectLanguages.js";
import { profilePath } from "../src/shared/helpers/workspace/profilePath.js";
import type { Language } from "../src/shared/types/workspace/Language.js";
import { defined, tempDir, testDatabase } from "./helpers.js";

const PROFILES = path.resolve("config", "quality", "profiles");

/** A folder with the given files; the content is "" unless given. */
const folderWith = (files: Record<string, string>): string => {
  const dir = tempDir();
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  return dir;
};

const crlf = (...lines: string[]) => lines.join("\r\n");

/** Profiles in code, so the tests do not depend on what developers put in config/quality/profiles. */
class FakeProfiles implements IProfileSource {
  asked: Language[] = [];
  constructor(private readonly profiles: Partial<Record<Language, Omit<QualityProfile, "language">>>) {}
  profile(language: Language): QualityProfile {
    this.asked.push(language);
    return { language, ...defined(this.profiles[language], `profile ${language}`) };
  }
}

describe("FileProfileSource on config/quality/profiles", () => {
  const source = new FileProfileSource(PROFILES);
  const VERSION = /^\d+\.\d+\.\d+$/;

  it("loads the TypeScript profile: the check config, what apply writes, pinned devDependencies", () => {
    const profile = source.profile("typescript");
    expect(profile.language).toBe("typescript");
    expect(profile.check.map((f) => f.path)).toEqual(["eslint.config.mjs"]);
    expect(profile.apply.map((f) => f.path)).toEqual(expect.arrayContaining(["eslint.config.aisdlc.mjs", "eslint.config.mjs"]));
    const check = defined(profile.check[0]).content;
    expect(check.length).toBeGreaterThan(0);
    // The repository gets the same profile the check uses, under its own name.
    expect(defined(profile.apply.find((f) => f.path === "eslint.config.aisdlc.mjs")).content).toBe(check);
    expect(Object.keys(profile.devDependencies)).toEqual(expect.arrayContaining(["eslint", "typescript-eslint", "@eslint/js"]));
    expect(Object.values(profile.devDependencies).every((v) => VERSION.test(v))).toBe(true);
  });

  it("loads the Python profile: ruff and mypy", () => {
    const profile = source.profile("python");
    expect(profile.check.map((f) => f.path)).toEqual(["ruff.toml", "mypy.ini"]);
    expect(profile.apply.map((f) => f.path)).toEqual(expect.arrayContaining(["ruff.aisdlc.toml", "ruff.toml", "mypy.ini"]));
    expect(profile.check.every((f) => f.content.length > 0)).toBe(true);
    expect(profile.devDependencies).toEqual({});
  });

  it("loads the .NET profile: the global analyzer config and the props file the build imports", () => {
    const profile = source.profile("dotnet");
    expect(profile.check.map((f) => f.path)).toEqual(["aisdlc.globalconfig", "aisdlc.props"]);
    expect(profile.apply.map((f) => f.path)).toEqual(expect.arrayContaining(["Directory.Build.props", "aisdlc.globalconfig"]));
    expect([...profile.check, ...profile.apply].every((f) => f.content.length > 0)).toBe(true);
    expect(profile.devDependencies).toEqual({});
  });
});

describe("FileProfileSource with a bad profile.yaml", () => {
  const profileWith = (manifest: string, files: Record<string, string> = { "a.mjs": "x" }) => {
    const folder = tempDir();
    const entries = Object.entries({ "profile.yaml": manifest, ...files }).map(([f, c]) => [`typescript/${f}`, c]);
    for (const [file, content] of entries) {
      mkdirSync(path.dirname(path.join(folder, defined(file))), { recursive: true });
      writeFileSync(path.join(folder, defined(file)), defined(content));
    }
    return new FileProfileSource(folder);
  };

  it("reads a valid manifest", () => {
    const profile = profileWith("check: [a.mjs]\napply:\n  sub/b.mjs: a.mjs\ndevDependencies:\n  eslint: \"1.2.3\"\n").profile("typescript");
    expect(profile).toEqual({
      language: "typescript", check: [{ path: "a.mjs", content: "x" }], apply: [{ path: "sub/b.mjs", content: "x" }],
      devDependencies: { eslint: "1.2.3" },
    });
  });

  it("refuses a path with .. in check or apply, and an absolute path", () => {
    expect(() => profileWith("check: [../a.mjs]\napply: {}\n").profile("typescript")).toThrow();
    expect(() => profileWith("check: [a.mjs]\napply:\n  ../outside.mjs: a.mjs\n").profile("typescript")).toThrow();
    expect(() => profileWith("check: [a.mjs]\napply:\n  b.mjs: ../a.mjs\n").profile("typescript")).toThrow();
    expect(() => profileWith("check: [/etc/passwd]\napply: {}\n").profile("typescript")).toThrow();
    expect(() => profileWith("check: [a.mjs]\napply:\n  C:/x.mjs: a.mjs\n").profile("typescript")).toThrow();
  });

  it("refuses a version that is not pinned as x.y.z", () => {
    for (const version of ["^1.2.3", "~1.2.3", "latest", "1.2", "1.2.3-beta"]) {
      expect(() => profileWith(`check: [a.mjs]\napply: {}\ndevDependencies:\n  eslint: "${version}"\n`).profile("typescript"))
        .toThrow();
    }
  });
});

describe("detectLanguages", () => {
  it("finds no language in an empty folder", () => {
    expect(detectLanguages(tempDir())).toEqual([]);
  });

  it("finds .NET by a solution or project file, TypeScript by package.json, Python by its project files", () => {
    expect(detectLanguages(folderWith({ "Shop.sln": "" }))).toEqual(["dotnet"]);
    expect(detectLanguages(folderWith({ "Shop.slnx": "" }))).toEqual(["dotnet"]);
    expect(detectLanguages(folderWith({ "Shop.csproj": "" }))).toEqual(["dotnet"]);
    expect(detectLanguages(folderWith({ "package.json": "{}" }))).toEqual(["typescript"]);
    for (const file of ["pyproject.toml", "setup.py", "setup.cfg", "requirements.txt"]) {
      expect(detectLanguages(folderWith({ [file]: "" }))).toEqual(["python"]);
    }
  });

  it("finds all three in a fixed order, and only in the top folder", () => {
    expect(detectLanguages(folderWith({ "pyproject.toml": "", "package.json": "{}", "Shop.sln": "" })))
      .toEqual(["dotnet", "typescript", "python"]);
    expect(detectLanguages(folderWith({ "src/package.json": "{}", "src/Shop.csproj": "", "tools/pyproject.toml": "" })))
      .toEqual([]);
  });
});

describe("profilePath", () => {
  it("puts a profile file under .aisdlc/profiles/<language>/ as a forward-slash path", () => {
    expect(profilePath("python", "ruff.toml")).toBe(".aisdlc/profiles/python/ruff.toml");
    expect(profilePath("typescript", "eslint.config.mjs")).toBe(".aisdlc/profiles/typescript/eslint.config.mjs");
    expect(profilePath("dotnet", "aisdlc.props")).toBe(".aisdlc/profiles/dotnet/aisdlc.props");
  });
});

describe("ProfileOverrideSource", () => {
  const source = new ProfileOverrideSource();
  const found = async (files: Record<string, string>) =>
    (await source.collect(folderWith(files))).map((f) => [f.rule, f.file, f.line]);

  it("is the gated profile source and applies to every workspace", async () => {
    expect(source.name).toBe("profile");
    expect(source.appliesTo()).toBe(true);
    const [finding] = await source.collect(folderWith({ "A.cs": "#pragma warning disable CA1822" }));
    expect(finding).toEqual({
      source: "profile", rule: "aisdlc/pragma-suppression", category: "maintainability", severity: "HIGH", file: "A.cs",
      line: 1, message: expect.any(String) as string,
    });
  });

  it("finds lowered severities in .editorconfig, with CRLF, comments and inline comments", async () => {
    const editorconfig = crlf(
      "root = true",
      "# dotnet_diagnostic.CA1000.severity = none",
      "; dotnet_diagnostic.CA1001.severity = none",
      "[*.cs]",
      "dotnet_diagnostic.CA1822.severity = none",
      "dotnet_diagnostic.CA1823.severity = warning",
      "dotnet_diagnostic.CA1824.severity = error",
      "dotnet_diagnostic.IDE0005.severity = silent # quiet",
      "dotnet_analyzer_diagnostic.category-Style.severity = suggestion",
      "dotnet_analyzer_diagnostic.severity = default",
      "Dotnet_Diagnostic.CA2000.severity=None",
      "dotnet_diagnostic.CA2001.severity = warning ; none",
      "indent_size = 4",
      "dotnet_style_qualification_for_field = none",
      "",
    );
    expect(await found({ ".editorconfig": editorconfig })).toEqual([
      ["aisdlc/severity-lowered", ".editorconfig", 5],
      ["aisdlc/severity-lowered", ".editorconfig", 8],
      ["aisdlc/severity-lowered", ".editorconfig", 9],
      ["aisdlc/severity-lowered", ".editorconfig", 10],
      ["aisdlc/severity-lowered", ".editorconfig", 11],
    ]);
  });

  it("finds lowered severities in a .globalconfig in a subfolder, with a forward-slash path", async () => {
    expect(await found({
      "src/Shop/team.globalconfig": "is_global = true\ndotnet_diagnostic.CA1062.severity = none\n",
      "src/Shop/ok.globalconfig": "is_global = true\ndotnet_diagnostic.CA1062.severity = warning\n",
    })).toEqual([["aisdlc/severity-lowered", "src/Shop/team.globalconfig", 2]]);
  });

  it("finds <NoWarn> codes beyond $(NoWarn) in project, props and targets files", async () => {
    const csproj = crlf(
      "<Project Sdk=\"Microsoft.NET.Sdk\">",
      "  <PropertyGroup>",
      "    <NoWarn>$(NoWarn)</NoWarn>",
      "    <NoWarn>$(NoWarn);CS1591;CA1822</NoWarn>",
      "  </PropertyGroup>",
      "</Project>",
    );
    const findings = await source.collect(folderWith({
      "src/Shop.csproj": csproj,
      "Directory.Build.props": "<Project><PropertyGroup><NoWarn>CA2007</NoWarn></PropertyGroup></Project>",
      "build/x.targets": "<Project>\n<NoWarn>$(NoWarn)</NoWarn>\n<NoWarn>IDE0005</NoWarn>\n</Project>",
    }));
    expect(findings.map((f) => [f.rule, f.file, f.line]).sort()).toEqual([
      ["aisdlc/nowarn", "Directory.Build.props", 1],
      ["aisdlc/nowarn", "build/x.targets", 3],
      ["aisdlc/nowarn", "src/Shop.csproj", 4],
    ]);
    expect(defined(findings.find((f) => f.file === "src/Shop.csproj")).message).toContain("CS1591, CA1822");
  });

  it("finds a <NoWarn> with a Condition or over several lines, and ignores other tags that start the same", async () => {
    const csproj = crlf(
      "<Project Sdk=\"Microsoft.NET.Sdk\">",
      "  <PropertyGroup>",
      "    <NoWarn Condition=\"'$(Configuration)' == 'Release'\">CA1822</NoWarn>",
      "    <NoWarn>",
      "      $(NoWarn);",
      "      CS1591",
      "    </NoWarn>",
      "    <NoWarnings>CA9999</NoWarnings>",
      "  </PropertyGroup>",
      "</Project>",
    );
    const findings = await source.collect(folderWith({ "src/Shop.csproj": csproj }));
    expect(findings.map((f) => [f.rule, f.line, f.message])).toEqual([
      ["aisdlc/nowarn", 3, "<NoWarn> hides CA1822; fix the code instead."],
      ["aisdlc/nowarn", 4, "<NoWarn> hides CS1591; fix the code instead."],
    ]);
  });

  it("does not take a comment that mentions SuppressMessage for a suppression", async () => {
    const cs = crlf(
      "// Never use SuppressMessage(\"Design\", \"CA1000\") here.",
      "/* SuppressMessage(\"x\") */",
      " * SuppressMessage( in a doc comment",
      "public class A { }",
    );
    expect(await found({ "src/A.cs": cs })).toEqual([]);
  });

  it("finds #pragma warning disable and SuppressMessage in C#, not #pragma warning restore", async () => {
    const cs = crlf(
      "namespace Shop;",
      "#pragma warning disable CA1822",
      "  #pragma warning restore CA1822",
      "[SuppressMessage(\"Design\", \"CA1000\")]",
      "[System.Diagnostics.CodeAnalysis.SuppressMessageAttribute(\"x\", \"CA1001\")]",
      "public class A { }",
    );
    expect(await found({ "src/A.cs": cs })).toEqual([
      ["aisdlc/pragma-suppression", "src/A.cs", 2],
      ["aisdlc/suppress-message", "src/A.cs", 4],
      ["aisdlc/suppress-message", "src/A.cs", 5],
    ]);
  });

  it("finds # type: ignore in Python", async () => {
    expect(await found({ "app/a.py": crlf("import os", "x = f()  # type: ignore[attr-defined]", "y = g() #type:ignore", "z = 1  # typed") }))
      .toEqual([["aisdlc/type-ignore", "app/a.py", 2], ["aisdlc/type-ignore", "app/a.py", 3]]);
  });

  it("finds nothing in other files, and skips node_modules, bin, obj, .aisdlc, .venv, .git, dist and coverage", async () => {
    expect(await found({
      "README.md": "#pragma warning disable CA1822\n# type: ignore\n",
      "a.ts": "// #pragma warning disable\n",
      "node_modules/pkg/A.cs": "#pragma warning disable CA1822\n",
      "bin/Debug/B.cs": "#pragma warning disable CA1822\n",
      "obj/C.cs": "#pragma warning disable CA1822\n",
      "src/obj/D.cs": "#pragma warning disable CA1822\n",
      ".aisdlc/profiles/dotnet/aisdlc.globalconfig": "dotnet_diagnostic.CA1.severity = none\n",
      ".venv/lib/site.py": "x = 1  # type: ignore\n",
      ".git/x.editorconfig/.editorconfig": "dotnet_diagnostic.CA1.severity = none\n",
      "dist/E.cs": "#pragma warning disable CA1822\n",
      "coverage/F.cs": "#pragma warning disable CA1822\n",
    })).toEqual([]);
  });

  it("skips files larger than 1 MB", async () => {
    const big = `#pragma warning disable CA1822\n${"// filler\n".repeat(110_000)}`;
    expect(await found({ "Big.cs": big, "Small.cs": "#pragma warning disable CA1822\n" }))
      .toEqual([["aisdlc/pragma-suppression", "Small.cs", 1]]);
  });
});

describe("EslintSource with the aisdlc profile", () => {
  /** Answers each call with the next result, and records the calls. */
  class SequenceRunner implements IProcessRunner {
    calls: { command: string; args: string[]; cwd: string }[] = [];
    constructor(private readonly answers: Partial<ProcessResult>[]) {}
    run(command: string, args: string[], cwd: string): Promise<ProcessResult> {
      this.calls.push({ command, args, cwd });
      return Promise.resolve({ exitCode: 0, stdout: "[]", stderr: "", ...this.answers[this.calls.length - 1] });
    }
  }

  const PACKAGES = ["@eslint/js", "eslint", "typescript-eslint"];
  const installed = (extra: Record<string, string> = {}) => folderWith({
    "package.json": "{}",
    ...Object.fromEntries(PACKAGES.map((p) => [`node_modules/${p}/package.json`, "{}"])),
    ...extra,
  });
  const output = (messages: { ruleId: string; message: string; line: number }[]) =>
    ({ exitCode: messages.length ? 1 : 0, stdout: JSON.stringify([{ filePath: "/work/src/a.ts", messages }]) });
  const PROFILE_ARGS = ["--no-install", "eslint", ".", "--format", "json", "--no-inline-config",
    "--config", ".aisdlc/profiles/typescript/eslint.config.mjs"];

  it("reports missing profile packages as one HIGH finding without running ESLint", async () => {
    const runner = new SequenceRunner([]);
    const workspace = folderWith({ "package.json": "{}", "node_modules/eslint/package.json": "{}", "eslint.config.mjs": "" });
    const findings = await new EslintSource(runner, PACKAGES).collect(workspace);
    expect(findings).toEqual([expect.objectContaining({
      source: "eslint", rule: "aisdlc/eslint-packages-missing", severity: "HIGH", file: "package.json",
    })]);
    const message = defined(findings[0]).message;
    expect(message).toContain("@eslint/js");
    expect(message).toContain("typescript-eslint");
    expect(message).not.toMatch(/devDependencies .*\beslint,/);
    expect(runner.calls).toEqual([]);
  });

  it("counts a package folder without package.json as missing", async () => {
    const runner = new SequenceRunner([]);
    const workspace = folderWith({ "package.json": "{}", "node_modules/eslint/index.js": "" });
    expect((await new EslintSource(runner, ["eslint"]).collect(workspace)).map((f) => f.rule))
      .toEqual(["aisdlc/eslint-packages-missing"]);
    expect(runner.calls).toEqual([]);
  });

  it("lints with the profile alone when the repository has no flat config", async () => {
    const workspace = installed({ ".eslintrc.json": "{}" });
    const runner = new SequenceRunner([output([{ ruleId: "no-var", message: "Unexpected var.", line: 2 }])]);
    const findings = await new EslintSource(runner, PACKAGES).collect(workspace);
    expect(runner.calls).toEqual([{ command: "npx", args: PROFILE_ARGS, cwd: workspace }]);
    expect(findings.map((f) => [f.rule, f.file, f.line])).toEqual([["no-var", "src/a.ts", 2]]);
  });

  it("also lints with the repository's flat config, and combines the findings without duplicates", async () => {
    const workspace = installed({ "eslint.config.js": "" });
    const runner = new SequenceRunner([
      output([{ ruleId: "no-var", message: "Unexpected var.", line: 2 }, { ruleId: "eqeqeq", message: "Use ===.", line: 3 }]),
      output([{ ruleId: "eqeqeq", message: "Use ===.", line: 3 }, { ruleId: "no-console", message: "No console.", line: 4 },
        { ruleId: "eqeqeq", message: "Use ===.", line: 7 }]),
    ]);
    const findings = await new EslintSource(runner, PACKAGES).collect(workspace);
    expect(runner.calls.map((c) => c.args)).toEqual([
      PROFILE_ARGS,
      ["--no-install", "eslint", ".", "--format", "json", "--no-inline-config"],
    ]);
    expect(runner.calls.every((c) => c.args.includes("--no-inline-config") && c.cwd === workspace)).toBe(true);
    expect(findings.map((f) => [f.rule, f.line])).toEqual([["no-var", 2], ["eqeqeq", 3], ["no-console", 4], ["eqeqeq", 7]]);
  });

  it("recognizes every flat config file name", async () => {
    for (const name of ["eslint.config.js", "eslint.config.mjs", "eslint.config.cjs", "eslint.config.ts", "eslint.config.mts",
      "eslint.config.cts"]) {
      const runner = new SequenceRunner([]);
      await new EslintSource(runner, PACKAGES).collect(installed({ [name]: "" }));
      expect(runner.calls).toHaveLength(2);
    }
  });

  it("fails when the repository's own run crashes, so findings never look fixed", async () => {
    const runner = new SequenceRunner([{ stdout: "[]" }, { exitCode: 2, stdout: "", stderr: "Cannot find module" }]);
    await expect(new EslintSource(runner, PACKAGES).collect(installed({ "eslint.config.mjs": "" })))
      .rejects.toThrow(/eslint failed: Cannot find module/);
  });
});

describe("RunQualityCheck writes the profiles into the copy", () => {
  it("places the check files of each detected language under .aisdlc/profiles before the stages run", async () => {
    const work = tempDir();
    const profiles = new FakeProfiles({
      typescript: { check: [{ path: "eslint.config.mjs", content: "export default [];\n" }], apply: [], devDependencies: {} },
      python: {
        check: [{ path: "ruff.toml", content: "[lint]\n" }, { path: "nested/mypy.ini", content: "[mypy]\n" }],
        apply: [], devDependencies: {},
      },
      dotnet: { check: [{ path: "aisdlc.props", content: "<Project/>" }], apply: [], devDependencies: {} },
    });
    const seen: Record<string, string | undefined> = {};
    let removedAfterCollect = false;
    const snapshot: IWorkspaceSnapshot = {
      copy: (_repository, target) => {
        mkdirSync(target, { recursive: true });
        writeFileSync(path.join(target, "package.json"), "{}");
        writeFileSync(path.join(target, "pyproject.toml"), "");
        return Promise.resolve();
      },
      remove: (target) => {
        removedAfterCollect = Object.keys(seen).length > 0;
        rmSync(target, { recursive: true, force: true });
        return Promise.resolve(undefined);
      },
    };
    const read = (workspace: string, file: string) => {
      const full = path.join(workspace, file);
      return existsSync(full) ? readFileSync(full, "utf8") : undefined;
    };
    const runs: IQualityRunFactory = {
      forRun: () => ({
        source: {
          name: "quality",
          collect: (workspace) => {
            for (const file of [".aisdlc/profiles/typescript/eslint.config.mjs", ".aisdlc/profiles/python/ruff.toml",
              ".aisdlc/profiles/python/nested/mypy.ini", ".aisdlc/profiles/dotnet/aisdlc.props"]) {
              seen[file] = read(workspace, file);
            }
            return Promise.resolve([]);
          },
          report: () => [{ stage: "lint", ran: true, findings: [] }, { stage: "sonar", ran: true, findings: [] }],
          limitations: () => [],
        },
        release: () => Promise.resolve(undefined),
      }),
    };
    const check = new RunQualityCheck(work, snapshot, { ensureAvailable: () => Promise.resolve() },
      { restore: () => Promise.resolve() }, runs, profiles,
      new QualityGate(new QualityPolicy(["BLOCKER", "HIGH", "MEDIUM", "LOW"], [], 3)), { emit: () => undefined });

    expect((await check.execute("repo")).verdict.passed).toBe(true);
    expect(seen).toEqual({
      ".aisdlc/profiles/typescript/eslint.config.mjs": "export default [];\n",
      ".aisdlc/profiles/python/ruff.toml": "[lint]\n",
      ".aisdlc/profiles/python/nested/mypy.ini": "[mypy]\n",
      ".aisdlc/profiles/dotnet/aisdlc.props": undefined,
    });
    expect(profiles.asked).toEqual(["typescript", "python"]);
    expect(removedAfterCollect).toBe(true);
  });
});

describe("ApplyProfiles", () => {
  const profiles = () => new FakeProfiles({
    typescript: {
      check: [],
      apply: [{ path: "eslint.config.mjs", content: "export default [];\n" }, { path: "config/aisdlc.mjs", content: "a\nb\n" }],
      devDependencies: { eslint: "10.16.0", "typescript-eslint": "8.74.0", "@eslint/js": "10.0.1" },
    },
    python: { check: [], apply: [{ path: "ruff.toml", content: "line1\nline2\n" }], devDependencies: {} },
    dotnet: { check: [], apply: [{ path: "Directory.Build.props", content: "<Project/>\n" }], devDependencies: {} },
  });

  const PACKAGE = { name: "shop", devDependencies: { eslint: "9.0.0" }, dependencies: { "@eslint/js": "10.0.1" } };
  const typescriptRepo = () => folderWith({
    "package.json": crlf(...JSON.stringify(PACKAGE, null, 4).split("\n"), ""),
    "eslint.config.mjs": "export default [{ rules: {} }];\n",
  });

  const EXPECTED = [
    { language: "typescript", kind: "file", name: "eslint.config.mjs", status: "differs" },
    { language: "typescript", kind: "file", name: "config/aisdlc.mjs", status: "missing" },
    { language: "typescript", kind: "devDependency", name: "eslint", status: "differs", version: "10.16.0" },
    { language: "typescript", kind: "devDependency", name: "typescript-eslint", status: "missing", version: "8.74.0" },
    { language: "typescript", kind: "devDependency", name: "@eslint/js", status: "same", version: "10.0.1" },
  ];

  it("diff lists missing, same and differing files and versions, a dependency counting as installed, and changes nothing", () => {
    const repo = typescriptRepo();
    const before = readFileSync(path.join(repo, "package.json"), "utf8");
    expect(new ApplyProfiles(profiles()).diff(repo)).toEqual(EXPECTED);
    expect(existsSync(path.join(repo, "config", "aisdlc.mjs"))).toBe(false);
    expect(readFileSync(path.join(repo, "package.json"), "utf8")).toBe(before);
  });

  it("execute writes only what is missing, keeps package.json's indentation and CRLF, and leaves differences alone", () => {
    const repo = typescriptRepo();
    const changes = new ApplyProfiles(profiles()).execute(repo);
    expect(changes).toEqual(EXPECTED.map((c) => (c.status === "missing" ? { ...c, status: "added" } : c)));
    expect(readFileSync(path.join(repo, "config", "aisdlc.mjs"), "utf8")).toBe("a\nb\n");
    expect(readFileSync(path.join(repo, "eslint.config.mjs"), "utf8")).toBe("export default [{ rules: {} }];\n");
    const expected = {
      name: "shop", devDependencies: { eslint: "9.0.0", "typescript-eslint": "8.74.0" }, dependencies: { "@eslint/js": "10.0.1" },
    };
    expect(readFileSync(path.join(repo, "package.json"), "utf8"))
      .toBe(`${JSON.stringify(expected, null, 4).replaceAll("\n", "\r\n")}\r\n`);
  });

  it("execute a second time adds nothing", () => {
    const repo = typescriptRepo();
    const apply = new ApplyProfiles(profiles());
    apply.execute(repo);
    const after = readFileSync(path.join(repo, "package.json"), "utf8");
    const again = apply.execute(repo);
    expect(again.map((c) => c.status)).toEqual(["differs", "same", "differs", "same", "same"]);
    expect(readFileSync(path.join(repo, "package.json"), "utf8")).toBe(after);
  });

  it("adds a devDependencies section, sorted, with LF and two spaces, when package.json has none", () => {
    const repo = folderWith({ "package.json": "{\n  \"name\": \"shop\"\n}" });
    new ApplyProfiles(profiles()).execute(repo);
    expect(readFileSync(path.join(repo, "package.json"), "utf8")).toBe(`${JSON.stringify({
      name: "shop", devDependencies: { "@eslint/js": "10.0.1", eslint: "10.16.0", "typescript-eslint": "8.74.0" },
    }, null, 2)}\n`);
  });

  it("counts a file that differs only in line endings as the same", () => {
    const repo = folderWith({ "pyproject.toml": "", "ruff.toml": "line1\r\nline2\r\n", "Shop.csproj": "" });
    const apply = new ApplyProfiles(profiles());
    expect(apply.diff(repo)).toEqual([
      { language: "dotnet", kind: "file", name: "Directory.Build.props", status: "missing" },
      { language: "python", kind: "file", name: "ruff.toml", status: "same" },
    ]);
    expect(apply.execute(repo).map((c) => c.status)).toEqual(["added", "same"]);
    expect(readFileSync(path.join(repo, "Directory.Build.props"), "utf8")).toBe("<Project/>\n");
    expect(readFileSync(path.join(repo, "ruff.toml"), "utf8")).toBe("line1\r\nline2\r\n");
  });

  it("refuses a folder without a .NET, JavaScript/TypeScript or Python project", () => {
    const apply = new ApplyProfiles(profiles());
    const empty = folderWith({ "README.md": "" });
    expect(() => apply.diff(empty)).toThrow(DomainError);
    expect(() => apply.execute(empty)).toThrow(/No \.NET, JavaScript\/TypeScript or Python project found/);
  });
});

describe("aisdlc quality profile", () => {
  let app: App | undefined;
  afterEach(async () => { await app?.close(); app = undefined; });

  let home: string;
  beforeEach(() => {
    home = tempDir();
    cpSync(path.resolve("config"), path.join(home, "config"), { recursive: true });
  });

  const start = () => {
    app = createApp(appPaths(home), {
      database: testDatabase(),
      cleanup: {
        sandbox: { ensureAvailable: () => Promise.resolve() }, restorer: { restore: () => Promise.resolve() }, formatters: [],
        gates: { forRun: () => ({ evaluators: [], findingSources: [], release: () => Promise.resolve(undefined) }) },
      },
    });
    return app;
  };

  const run = (argv: string[]) => {
    const { command, args } = parse(argv);
    return dispatch(app ?? start(), defined(command, "command"), args, undefined);
  };

  const pinned = Object.entries(new FileProfileSource(PROFILES).profile("typescript").devDependencies);

  it("diff lists what is missing and points at apply; apply adds it; diff then shows it as the same", async () => {
    const repo = folderWith({ "package.json": "{\n  \"name\": \"shop\"\n}\n" });

    const diff = (await run(["quality", "profile", "diff", repo])).text.split("\n");
    expect(diff).toEqual(expect.arrayContaining([
      "- typescript: eslint.config.aisdlc.mjs missing",
      "- typescript: eslint.config.mjs missing",
      ...pinned.map(([name, version]) => `- typescript: devDependency ${name}@${version} missing`),
      "Run aisdlc quality profile apply to add what is missing.",
    ]));
    expect(existsSync(path.join(repo, "eslint.config.mjs"))).toBe(false);

    const applied = (await run(["quality", "profile", "apply", repo])).text.split("\n");
    expect(applied).toEqual(expect.arrayContaining([
      "+ typescript: eslint.config.aisdlc.mjs added",
      "+ typescript: eslint.config.mjs added",
      ...pinned.map(([name, version]) => `+ typescript: devDependency ${name}@${version} added`),
      "package.json changed: run npm install to update package-lock.json.",
    ]));
    expect(applied.some((l) => l.startsWith("Run aisdlc quality profile apply"))).toBe(false);
    expect(existsSync(path.join(repo, "eslint.config.aisdlc.mjs"))).toBe(true);
    const pkg = JSON.parse(readFileSync(path.join(repo, "package.json"), "utf8")) as { devDependencies: Record<string, string> };
    expect(pkg.devDependencies).toEqual(Object.fromEntries(pinned));

    writeFileSync(path.join(repo, "eslint.config.mjs"), "export default [];\n");
    const after = (await run(["quality", "profile", "diff", repo])).text.split("\n");
    expect(after).toEqual(expect.arrayContaining([
      "= typescript: eslint.config.aisdlc.mjs same",
      "! typescript: eslint.config.mjs differs (differs from the profile; kept as it is)",
    ]));
    expect(after.some((l) => l.startsWith("Run aisdlc quality profile apply"))).toBe(false);
  });

  it("apply without new devDependencies does not ask for npm install", async () => {
    const repo = folderWith({ "pyproject.toml": "" });
    const text = (await run(["quality", "profile", "apply", repo])).text;
    expect(text).toContain("+ python: ruff.toml added");
    expect(text).not.toContain("npm install");
    expect(existsSync(path.join(repo, "mypy.ini"))).toBe(true);
  });

  it("refuses a folder without a project, and explains its usage for an unknown action", async () => {
    await expect(run(["quality", "profile", "diff", tempDir()])).rejects.toThrow(/No \.NET, JavaScript\/TypeScript or Python project found/);
    await expect(run(["quality", "profile"])).rejects.toThrow(/Use: quality check/);
    await expect(run(["quality", "profile", "remove"])).rejects.toThrow(/Use: quality check/);
  });
});

describe("the TypeScript profile", () => {
  it("allows only strict equality, also against null", async () => {
    const eslint = new ESLint({ cwd: tempDir(), overrideConfigFile: path.join(PROFILES, "typescript", "eslint.config.mjs") });
    const [result] = await eslint.lintText(
      "export const same = (a, b) => a == b || a != null;\nexport const strict = (a, b) => a === b;\n", { filePath: "x.mjs" });
    expect(defined(result).messages.map((m) => [m.ruleId, m.line])).toEqual([["eqeqeq", 1], ["eqeqeq", 1]]);
  }, 30_000); // loads ESLint and typescript-eslint: over 5 s in a busy full run

  it("knows Node's globals in JavaScript, and still reports a name that is defined nowhere", async () => {
    const eslint = new ESLint({ cwd: tempDir(), overrideConfigFile: path.join(PROFILES, "typescript", "eslint.config.mjs") });
    const node = "export const env = process.env.HOME ?? Buffer.from(new URL(\"file:///a\").pathname).toString();\n"
      + "export const stop = () => { const c = new AbortController(); setTimeout(() => { c.abort(); }, 1); console.log(AbortSignal.name); };\n";
    for (const filePath of ["x.mjs", "x.js"]) {
      const [result] = await eslint.lintText(node, { filePath });
      expect(defined(result).messages.map((m) => m.message), filePath).toEqual([]);
    }
    const [typo] = await eslint.lintText("export const env = proces.env;\n", { filePath: "y.mjs" });
    expect(defined(typo).messages.map((m) => m.ruleId)).toEqual(["no-undef"]);
  }, 30_000);
});
