# ADR 0015: Good-practice proofs, approved by a person and stored Brotli-encoded

- **Status:** Accepted (storage, import, crystallizing and approval; the plan check against proofs follows)
- **Date:** 2026-12-04

## Context
aisdlc is a deterministic harness for small local models: what the harness already knows, the model should not have
to invent. Accepted solutions say what was done once; they are not written to be copied. The engineer wants a store
of **proofs**: snippets, file templates and steps that a person approved, which a plan or a spec is checked against
before code is written. Trust is zero: nothing a model or a file proposes is used until a person approved exactly
that content.

## Decision
- **A proof** has an `id` (stable across versions), a `kind` (`snippet`, `template` or `steps`), a `language`
  (`dotnet`, `typescript`, `python` or `any`), a `title`, `tags`, a body, and `always`: a mandatory checklist shown
  for every plan in its language, not only when it matches. Line endings become LF and tags lower case, sorted, so
  the same content has the same digest on every checkout. The digest is the sha256 of every reviewed field, so
  changing a tag or the title is a change as much as the body.
- **Versions.** A version's content never changes. A changed proof is a new draft version of the same id; the
  approved version stays in use until a person approves the draft, which then supersedes it (decided by the
  engineer on 2026-12-04, over "use a new id"). One approved and one draft version per id at most, enforced by
  partial unique indexes. Deprecating retires the id: its approved and waiting versions become `deprecated`, and
  no new content is accepted under it.
- **Two ways in, one approval.**
  - `aisdlc proof import [<folder>]` reads the Markdown files a developer maintains (YAML front matter, then the
    proof; `knowledge/proofs/` by default, which ships the seed proofs).
  - `aisdlc proof crystallize <solution> --id --title --language [--kind] [--tags]` keeps the change of an accepted
    solution as a draft, with the solution as its source.
  - Either way, every new or changed proof is saved as a draft and **one approval** (kind `proof`, ADR 0004) covers
    them all. Its target names each draft and version and the first 12 hex characters of the sha256 over their
    digests: a draft that changes after the request no longer matches, and the approval is refused. Approving puts
    exactly the named drafts in use and supersedes the versions they replace in one transaction: one decision is
    never half applied. Before that, each draft is saved on its own and a failed save is reported without stopping
    the others; the approval then covers only the drafts that were saved.
- **Only a person decides.** `aisdlc approve` and `aisdlc proof deprecate` need an interactive terminal and ask y/N
  (ADR 0009). There is no MCP tool to approve or deprecate a proof.
- **Encoded at rest.** The body is stored only as Brotli (RFC 7932, `node:zlib`, text mode, maximum quality) in a
  `bytea` column, behind the `IContentCodec` port: an existing algorithm, no new dependency. The plain text is used
  once, on write, to build the search vector (title weight A, tags B, body D) from the same normalized words
  `TextNormalizer` gives prompts, so a lookup's terms match it.

## Consequences
- **+** A small model can be handed approved code and steps instead of exploring; the plan check (next step) needs
  no model to find them.
- **+** Prompt injection in a file or a solution cannot put a proof in use: a person approves the exact digest.
- **+** Maintaining a proof is editing its file and importing again; the old version keeps working until the change
  is approved.
- **−** One y/N per import. Reviewing is `aisdlc proof show <id>` per draft.
- **−** The database is not readable with plain SQL for bodies; `proof show` decodes them.
