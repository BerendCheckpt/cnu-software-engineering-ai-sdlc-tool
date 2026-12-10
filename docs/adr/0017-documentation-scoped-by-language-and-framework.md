# ADR 0017: Documentation picked by language, framework and version; `sync-documentation`

- **Status:** Accepted
- **Date:** 2026-12-10
- **Extends:** [ADR 0004](0004-human-approval-gate.md)

## Context
`aisdlc cleanup finish` writes a Docs column for every security finding in the pull request. The column linked
JavaScript findings on a Node repository to .NET and ASP.NET Core release notes: `javascript:S5852` (regex
backtracking) to ".NET 11 › Regular expression improvements", `javascript:S5443` (`/tmp`) to "Blazor › JavaScript
interop". The search had no language or framework filter, the documentation is mostly .NET and Angular, and the top
hit was taken however weak it was. Every link also opened the top of its page, not its section.

## Decision
- **`config/sources.yaml` is the one list of documentation links.** Framework and version are the folders of
  `knowledge/docs/<framework>/<version>/<id>.md`. No second file tracks the links. The PostgreSQL tables `doc_sources`
  and `doc_chunks` stay as the search index, but are a cache: the list and the archive can rebuild every row.
- **New tags in `sources.yaml`:**
  - `frameworks`: per framework, the `languages` it documents, an optional `requires` (a part the repository must
    use, such as `aspnetcore`) and an optional `versionFrom` (the part whose major version picks its pages, such as
    `dotnet`). Every source's framework must be listed.
  - `anchorStyles`: per allowed host, how it turns a heading into its `#id` (`hyphen` or `underscore`). These were
    checked against the live pages. A host without a style gets page links only, never a guessed anchor.
- **A finding's link:**
  1. Its **language** comes from the rule's SonarQube repository (`javascript:`, `csharpsquid:`, …), else from a
     single-language scanner (`roslyn`, `ruff`, `mypy`), else from the file's extension. No language means no link.
  2. Its **frameworks** are those of that language whose `requires` the repository meets. The repository's stack is
     read from `package.json` and from `.csproj` files up to three folders deep.
  3. The **version** is the repository's major version when `versionFrom` gives one. When that version is unknown,
     or the framework has no `versionFrom`, only the framework's latest version counts (`latest`, else its highest
     number). `any` always counts.
  4. The **relevance**: the best ranked section must share at least 2 distinct terms, and a quarter of the terms, with
     the finding's message. Scanner stock phrasing ("make sure … here") and the rule id do not count.
  5. The **URL** is the section's anchor.
- **`aisdlc sync-documentation [<id…> | --framework f [--version v] | --all] [--dry-run]`**, and the MCP tool
  `sync_documentation`:
  - An archived page is split into sections again (new anchors, new chunking rules). Nothing is downloaded.
  - A page only the index holds is written to the archive from its sections, and never downloaded again.
  - An indexed page that `sources.yaml` no longer lists is archived first, then taken out of the index.
  - Only a **missing** page is downloaded, and only after a person approves it (ADR 0004). The use case can only
    request approvals, so the MCP tool can only request. The CLI asks once, at an interactive terminal (ADR 0009),
    to approve and download them all. Without a terminal it only requests. `UrlPolicy` checks every URL before it is
    requested and again before it is fetched.
  - One page that fails is reported, and the rest go on.

## Consequences
- **+** A JavaScript finding is never linked to .NET documentation; most findings on a Node repository now get no
  link, until JavaScript pages are added to `sources.yaml`.
- **+** Links open the section, and existing installs get the anchors without downloading anything: run
  `aisdlc sync-documentation` once.
- **+** The search index can be rebuilt from files, so it can be shared or thrown away.
- **−** Anchors are computed from heading text. A site that changes its id scheme breaks the anchor, but the link still
  opens the right page.
- **−** The C# language pages (12–15) are not matched to a project's `LangVersion`; only the latest counts.
