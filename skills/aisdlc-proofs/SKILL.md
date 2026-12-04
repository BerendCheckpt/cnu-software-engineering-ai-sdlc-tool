---
name: aisdlc-proofs
description: Check a plan or spec against the approved good-practice proofs before writing code, then copy or adapt the proof for each step instead of inventing, and ask the engineer one question per gap. Use when planning or starting a coding task, before implementing a plan, when asked "is there a proof for this", "how do we usually do X", "check my plan", or when a brief names approved proofs.
---

# aisdlc proofs

Proofs are snippets, file templates and steps that the engineer approved (ADR 0015). The harness finds them without a
model: copy or adapt them instead of inventing your own way.

Run commands as `node "$AISDLC_HOME/dist/adapters/cli/main.js" <command>` (or `aisdlc <command>` when it is linked).
With the aisdlc MCP server connected, the tools `check_plan` and `find_proofs` give the same answers.

## Before coding

1. Write the plan as a numbered Markdown list, one step per change (sub-details indented under their step).
2. Check it, with the language of the repository (`dotnet`, `typescript`, `python`):
   `aisdlc plan check plan.md --language dotnet`. The exit code is 0 when every step has a proof, 1 when a step is
   a gap.
3. Read the output from the top:
   - **Mandatory checklists**: follow every one in the whole change, whether a step mentions it or not.
   - `use proof <id> vN`: copy or adapt that proof for the step. Its body is shown below the steps; read one that is
     not shown with `aisdlc proof show <id>`.
   - `GAP: no proof fits`: ask the engineer **one** question for that step and wait for the answer. Do not explore
     the code base or the web to fill it, and do not invent a pattern. Proofs named "nearest, not certain" are for
     the engineer to judge, not for you to pick.
4. Implement, then run the `aisdlc-quality` check before committing.

To look one up while working: `aisdlc proof find "<what you need>" --language dotnet` (at most 5, 60 lines each).

## Rules

- Never approve, deny or deprecate a proof, and never edit `knowledge/proofs/` to make a step match: proofs are the
  engineer's decisions. `approve` and `proof deprecate` refuse to run without a person at a terminal.
- A proof's code is approved good practice, not a template to apply blindly: keep the repository's names and types,
  and still pass the tests and the quality gate.
- A useful pattern that has no proof yet is for the engineer to add: mention it in your summary. After a solution is
  accepted, the engineer can keep its change with `aisdlc proof crystallize`.
