---
id: one-error-handler-per-write
kind: steps
language: any
title: In a run or loop, each database write has its own error handling
tags: [database, error-handling, resilience, loop]
always: true
---
1. Give each write inside a loop or batch run its own try/catch.
2. On failure, log the item, the operation and the error, record it as failed, and continue with the next item.
3. Report the failed items at the end of the run, with their count.
4. Use one transaction instead only when the writes are one decision that must never be half applied, and say so in
   a comment.
