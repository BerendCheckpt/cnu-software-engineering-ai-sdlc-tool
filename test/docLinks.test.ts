import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DocRelevance } from "../src/domain/classes/docs/DocRelevance.js";
import { DocScopeResolver } from "../src/domain/classes/docs/DocScopeResolver.js";
import { HeadingAnchor } from "../src/domain/classes/docs/HeadingAnchor.js";
import { MarkdownChunker } from "../src/domain/classes/docs/MarkdownChunker.js";
import { findingLanguage } from "../src/domain/helpers/docs/findingLanguage.js";
import type { Finding } from "../src/domain/interfaces/cleanup/Finding.js";
import type { DocSource } from "../src/domain/interfaces/docs/DocSource.js";
import type { RepositoryStack } from "../src/domain/interfaces/docs/RepositoryStack.js";
import { WorkspaceStackDetector } from "../src/infrastructure/classes/docs/WorkspaceStackDetector.js";
import { YamlSourceCatalog } from "../src/infrastructure/classes/docs/YamlSourceCatalog.js";
import { loadNoiseRules } from "../src/infrastructure/helpers/migration/loadNoiseRules.js";
import { tempDir } from "./helpers.js";

const finding = (rule: string, file = "src/a.ts", source = "sonar"): Finding =>
  ({ source, rule, category: "security", severity: "HIGH", file, message: "" });

const stack = (components: Record<string, string | undefined>): RepositoryStack => ({ components: new Map(Object.entries(components)) });

describe("the language of a finding", () => {
  it("comes from the SonarQube rule repository, in any case", () => {
    expect(findingLanguage(finding("javascript:S5852", "x.ts"))).toBe("javascript");
    expect(findingLanguage(finding("JSSECURITY:S2076", "x.ts"))).toBe("javascript");
    expect(findingLanguage(finding("typescript:S5332", "x.js"))).toBe("typescript");
    expect(findingLanguage(finding("tssecurity:S3649"))).toBe("typescript");
    expect(findingLanguage(finding("python:S5443"))).toBe("python");
    expect(findingLanguage(finding("pythonsecurity:S3649"))).toBe("python");
    expect(findingLanguage(finding("csharpsquid:S2068"))).toBe("csharp");
    expect(findingLanguage(finding("roslyn.sonaranalyzer.security.cs:S3649"))).toBe("csharp");
    expect(findingLanguage(finding("nuget:Newtonsoft.Json", "Shop.csproj", "nuget"))).toBe("csharp");
  });

  it("comes from the source for the linters of one language", () => {
    expect(findingLanguage(finding("CA5350", "", "roslyn"))).toBe("csharp");
    expect(findingLanguage(finding("S307", "", "ruff"))).toBe("python");
    expect(findingLanguage(finding("misc", "", "MyPy"))).toBe("python");
  });

  it("falls back to the file extension", () => {
    expect(findingLanguage(finding("curl-auth-header", "scripts/run.mjs", "gitleaks"))).toBe("javascript");
    expect(findingLanguage(finding("no-eval", "src/App.TSX", "eslint"))).toBe("typescript");
    expect(findingLanguage(finding("generic-api-key", "src\\Orders.cs", "gitleaks"))).toBe("csharp");
    expect(findingLanguage(finding("web:S5725", "index.cjs"))).toBe("javascript");
  });

  it("is unknown for a file of no language, so the finding gets no link", () => {
    expect(findingLanguage(finding("generic-api-key", ".env", "gitleaks"))).toBeUndefined();
    expect(findingLanguage(finding("generic-api-key", "README.md", "gitleaks"))).toBeUndefined();
    expect(findingLanguage(finding("npm:lodash", "package.json", "npm-audit"))).toBeUndefined();
  });
});

describe("the documentation a finding may link to", () => {
  const catalog = new YamlSourceCatalog(path.resolve("config", "sources.yaml"));
  const resolver = new DocScopeResolver(catalog.frameworks(), catalog.all());

  it("is only JavaScript docs for a JavaScript finding in a Node repository", () => {
    expect(resolver.scopesFor("javascript", stack({ node: undefined }))).toEqual([
      { framework: "javascript", versions: ["latest", "any"] },
    ]);
  });

  it("adds the frameworks a TypeScript repository uses, at its version", () => {
    expect(resolver.scopesFor("TypeScript", stack({ node: undefined, typescript: undefined, angular: "20", vitest: undefined }))).toEqual([
      { framework: "typescript", versions: ["latest", "any"] },
      { framework: "javascript", versions: ["latest", "any"] },
      { framework: "vitest", versions: ["any"] },
      { framework: "angular", versions: ["20", "latest", "any"] },
    ]);
  });

  it("takes ASP.NET Core and xUnit only when the project uses them, at its .NET version", () => {
    expect(resolver.scopesFor("csharp", stack({ dotnet: "10", aspnetcore: undefined, xunit: undefined }))).toEqual([
      { framework: "csharp", versions: ["15", "any"] },
      { framework: "dotnet", versions: ["10", "latest", "any"] },
      { framework: "aspnetcore", versions: ["10", "latest", "any"] },
      { framework: "xunit", versions: ["any"] },
    ]);
    expect(resolver.scopesFor("csharp", stack({ dotnet: "9" })).map((s) => s.framework)).toEqual(["csharp", "dotnet"]);
  });

  it("takes only the latest version when the repository's version is unknown", () => {
    expect(resolver.scopesFor("csharp", stack({ dotnet: undefined, aspnetcore: undefined }))).toEqual([
      { framework: "csharp", versions: ["15", "any"] },
      { framework: "dotnet", versions: ["11", "any"] },
      { framework: "aspnetcore", versions: ["11", "any"] },
    ]);
    expect(resolver.scopesFor("typescript", stack({ angular: undefined })).find((s) => s.framework === "angular"))
      .toEqual({ framework: "angular", versions: ["latest", "any"] });
  });

  it("never offers a .NET framework to JavaScript or Python", () => {
    const frameworks = (language: string) => resolver.scopesFor(language, stack({ dotnet: "11", aspnetcore: undefined }))
      .map((s) => s.framework);
    expect(frameworks("javascript")).toEqual(["javascript"]);
    expect(frameworks("python")).toEqual([]);
  });

  it("without a repository, takes every framework of the language at its latest version", () => {
    expect(resolver.scopesFor("typescript").map((s) => s.framework)).toEqual(["typescript", "javascript", "vitest", "angular"]);
  });
});

describe("a relevant documentation section", () => {
  const relevance = new DocRelevance();
  const chunk = (heading: string, content: string) => ({ sourceId: "s", heading, content, url: "https://x" });
  const regex = relevance.queryTerms(
    "Make sure the regex used here, which is vulnerable to super-linear runtime due to backtracking, cannot lead to denial of service.");

  it("drops Sonar's stock phrasing from the query", () => {
    expect(regex).not.toContain("make");
    expect(regex).not.toContain("sure");
    expect(regex).toContain("regex");
    expect(regex).toContain("backtrack");
  });

  it("shares enough terms with the finding", () => {
    expect(relevance.isRelevant(regex, chunk("Regular expressions",
      "A regex with nested quantifiers can backtrack for super-linear runtime, a denial of service."))).toBe(true);
  });

  it("is not a section that shares one word by chance", () => {
    expect(relevance.isRelevant(regex, chunk("Process API expansion", "The new runtime API starts processes."))).toBe(false);
  });
});

describe("section anchors", () => {
  it("follow each site's own ids", () => {
    // Taken from the live pages on 2026-12-10.
    expect(HeadingAnchor.slug("Regular expression improvements", "hyphen")).toBe("regular-expression-improvements");
    expect(HeadingAnchor.slug("Console FORCE\\_COLOR support", "hyphen")).toBe("console-force_color-support");
    expect(HeadingAnchor.slug("System.Text.Json improvements", "hyphen")).toBe("systemtextjson-improvements");
    expect(HeadingAnchor.slug("Generic Complex<T>", "hyphen")).toBe("generic-complext");
    expect(HeadingAnchor.slug("Collections, numerics, and low-level I/O", "hyphen")).toBe("collections-numerics-and-low-level-io");
    expect(HeadingAnchor.slug("Reading signals in `OnPush` components", "hyphen")).toBe("reading-signals-in-onpush-components");
    expect(HeadingAnchor.slug("What are signals?", "hyphen")).toBe("what-are-signals");
    expect(HeadingAnchor.slug("Strict `null` & `undefined` Checks", "hyphen")).toBe("strict-null--undefined-checks");
    expect(HeadingAnchor.slug("Regular expressions", "underscore")).toBe("regular_expressions");
    expect(HeadingAnchor.slug("Representing dates & times", "underscore")).toBe("representing_dates_times");
    expect(HeadingAnchor.slug("[Linked title](https://x.example/a)", "hyphen")).toBe("linked-title");
  });

  it("keep only the title of each link, wherever it is in the heading", () => {
    expect(HeadingAnchor.slug("Use [`fetch`](https://x.example/f) and [XHR](https://x.example/x)", "hyphen"))
      .toBe("use-fetch-and-xhr");
    expect(HeadingAnchor.slug("[a[b](https://x.example/b)", "hyphen")).toBe("ab");
    expect(HeadingAnchor.slug("Not [a link] (here)", "hyphen")).toBe("not-a-link-here");
    expect(HeadingAnchor.slug("Open [bracket", "hyphen")).toBe("open-bracket");
    expect(HeadingAnchor.slug("[no](end", "hyphen")).toBe("noend");
  });

  it("make an id in linear time, however many brackets a heading has (typescript:S8786)", () => {
    const start = performance.now();
    HeadingAnchor.slug(`${"[".repeat(200_000)}x`, "hyphen");
    HeadingAnchor.slug(`${"[a]".repeat(100_000)}x`, "hyphen");
    HeadingAnchor.slug(`${"[a](".repeat(100_000)}x`, "hyphen");
    expect(performance.now() - start).toBeLessThan(500);
  });

  it("number a repeated heading, as xunit.net does", () => {
    const anchors = new HeadingAnchor("hyphen");
    expect(["Via source code", "Using VS Code", "Via source code"].map((t) => anchors.next(t)))
      .toEqual(["via-source-code", "using-vs-code", "via-source-code-1"]);
  });

  const page = (url: string): DocSource => ({ id: "p", framework: "dotnet", version: "11", url });
  const markdown = "# Libraries\n\nIntro.\n\n## Text handling\n\nText.\n\n### Regular expression improvements\n\nRegex.";

  it("point each section at its heading on a host with a style", () => {
    const chunker = new MarkdownChunker([], { "learn.microsoft.com": "hyphen" });
    const chunks = chunker.chunk(page("https://learn.microsoft.com/en-us/dotnet/x"), markdown);
    expect(chunks.map((c) => [c.heading, c.url])).toEqual([
      ["Libraries", "https://learn.microsoft.com/en-us/dotnet/x#libraries"],
      ["Text handling", "https://learn.microsoft.com/en-us/dotnet/x#text-handling"],
      ["Text handling › Regular expression improvements", "https://learn.microsoft.com/en-us/dotnet/x#regular-expression-improvements"],
    ]);
  });

  it("keep the anchor on a continued section, and give the page on a host without a style", () => {
    const long = `## Long\n${Array.from({ length: 70 }, (_, i) => `line ${String(i)}`).join("\n")}`;
    const chunks = new MarkdownChunker([], { "learn.microsoft.com": "hyphen" }).chunk(page("https://learn.microsoft.com/a"), long);
    expect(chunks.map((c) => c.url)).toEqual(["https://learn.microsoft.com/a#long", "https://learn.microsoft.com/a#long"]);
    expect(new MarkdownChunker().chunk(page("https://xunit.net/docs"), markdown).every((c) => c.url === "https://xunit.net/docs"))
      .toBe(true);
  });

  it("ignore a # line inside a code block: a shell comment is no heading", () => {
    const withCode = "## Test runs\n\nRun:\n\n```bash\n# Stop the complete run after 90 seconds.\ndotnet test --timeout 90s\n```\n\n" +
      "~~~\n# also not a heading\n~~~\n\n## Next\n\nText.";
    const chunks = new MarkdownChunker([], { "learn.microsoft.com": "hyphen" }).chunk(page("https://learn.microsoft.com/a"), withCode);
    expect(chunks.map((c) => c.heading)).toEqual(["Test runs", "Next"]);
    expect(chunks[0]?.content).toContain("# Stop the complete run after 90 seconds.");
    expect(chunks[1]?.url).toBe("https://learn.microsoft.com/a#next");
  });

  it("give a heading that links to itself, as on MDN, as plain text, and leave out MDN's footer", () => {
    const mdn: DocSource = { id: "re", framework: "javascript", version: "latest",
      url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions" };
    const chunker = new MarkdownChunker(loadNoiseRules(path.resolve("config", "noise.yaml")).boilerplateHeadings,
      { "developer.mozilla.org": "underscore" });
    const page = "## [Writing a pattern](#writing_a_pattern)\n\nText.\n\n### [Escaping](#escaping)\n\nMore.\n\n" +
      "## [Help improve MDN](#help_improve_mdn)\n\nWas this page helpful?";
    expect(chunker.chunk(mdn, page).map((c) => [c.heading, c.url])).toEqual([
      ["Writing a pattern", `${mdn.url}#writing_a_pattern`],
      ["Writing a pattern › Escaping", `${mdn.url}#escaping`],
    ]);
  });

  it("survive turning cached sections back into a page", () => {
    const source = page("https://learn.microsoft.com/a");
    const chunker = new MarkdownChunker([], { "learn.microsoft.com": "hyphen" });
    const chunks = chunker.chunk(source, `Before.\n\n${markdown}\n\n## Other\n\nMore.`);
    expect(chunker.chunk(source, MarkdownChunker.join(chunks, source.id))).toEqual(chunks);
  });
});

describe("the stack of a repository", () => {
  const detect = (files: Record<string, string>) => {
    const root = tempDir();
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), content);
    }
    return Object.fromEntries(new WorkspaceStackDetector().detect(root).components);
  };

  it("is Node for a package.json without TypeScript", () => {
    expect(detect({ "package.json": JSON.stringify({ dependencies: { pg: "^8" } }), "scripts/run.mjs": "" })).toEqual({ node: undefined });
  });

  it("reads Angular's major version, Vitest and TypeScript", () => {
    expect(detect({ "package.json": JSON.stringify({
      dependencies: { "@angular/core": "~20.1.0" }, devDependencies: { vitest: "^3", typescript: "5.9.2" } }) }))
      .toEqual({ node: undefined, angular: "20", vitest: undefined, typescript: undefined });
  });

  it("reads the .NET version, ASP.NET Core and xUnit from nested projects", () => {
    expect(detect({
      "src/Shop/Shop.csproj": '<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>',
      "test/Shop.Tests/Shop.Tests.csproj": '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="xunit.v3" Version="3.0.0" /></ItemGroup></Project>',
    })).toEqual({ dotnet: "10", aspnetcore: undefined, xunit: undefined });
  });

  it("reads TargetFrameworks and the ASP.NET Core framework reference", () => {
    expect(detect({ "Api.csproj": "<Project><PropertyGroup><TargetFrameworks>net9.0;net10.0</TargetFrameworks></PropertyGroup>" +
      '<ItemGroup><FrameworkReference Include="Microsoft.AspNetCore.App" /></ItemGroup></Project>' }))
      .toEqual({ dotnet: "9", aspnetcore: undefined });
  });

  it("knows Python from its project files, and nothing from an empty folder", () => {
    expect(detect({ "pyproject.toml": "[project]\nname='x'\n" })).toEqual({ python: undefined });
    expect(detect({})).toEqual({});
  });
});

describe("the frameworks in config/sources.yaml", () => {
  const write = (yaml: string) => {
    const file = path.join(tempDir(), "sources.yaml");
    writeFileSync(file, yaml);
    return file;
  };
  const base = "allowedHosts: [learn.microsoft.com]\nrepositoryHosts: [github.com]\n";

  it("are read with their languages, requirements and anchor styles", () => {
    const catalog = new YamlSourceCatalog(path.resolve("config", "sources.yaml"));
    expect(catalog.frameworks().aspnetcore).toEqual({ languages: ["csharp"], requires: "aspnetcore", versionFrom: "dotnet" });
    expect(catalog.anchorStyles()["developer.mozilla.org"]).toBe("underscore");
    expect(catalog.anchorStyles()["learn.microsoft.com"]).toBe("hyphen");
    for (const source of catalog.all()) expect(catalog.frameworks()[source.framework], source.id).toBeDefined();
  });

  it("refuse a source whose framework is not listed", () => {
    expect(() => new YamlSourceCatalog(write(`${base}frameworks:\n  dotnet: { languages: [csharp] }\nanchorStyles: {}\n` +
      "sources:\n  - { id: x, framework: blazor, version: '10', url: https://learn.microsoft.com/x }\n")))
      .toThrow(/blazor.*frameworks/);
  });

  it("refuse an anchor style for a host that is not allowed", () => {
    expect(() => new YamlSourceCatalog(write(`${base}frameworks: {}\nanchorStyles:\n  evil.example.com: hyphen\nsources: []\n`)))
      .toThrow(/evil\.example\.com.*allowedHosts/);
  });

  it("must be there", () => {
    expect(() => new YamlSourceCatalog(write(`${base}sources: []\n`))).toThrow(/frameworks/);
  });
});
