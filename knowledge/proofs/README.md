# Proofs

Good-practice proofs (ADR 0015): snippets, templates and steps a person approved, so a coding agent copies them
instead of inventing. Each `*.md` file below is one proof: YAML front matter, then the proof itself.

```markdown
---
id: repository-pattern          # 1-64 lowercase letters, digits and dashes; stable across versions
kind: snippet                   # snippet | template | steps
language: dotnet                # dotnet | typescript | python | any
title: Repository pattern, no SQL in services
tags: [repository, data-access]
always: false                   # true: a mandatory checklist for every plan in this language
---
The proof.
```

Import them with `aisdlc proof import` (this folder is the default). Every new or changed proof becomes a draft, and
one approval covers them all: review with `aisdlc proof show <id>`, then run `aisdlc approve <id>` yourself at a
terminal. A changed proof is a new version; the approved one stays in use until you approve the change.
