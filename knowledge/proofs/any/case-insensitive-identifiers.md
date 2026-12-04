---
id: case-insensitive-identifiers
kind: steps
language: any
title: Match identifiers from model output against config case-insensitively
tags: [identifiers, config, matching, llm]
always: true
---
1. Normalize both sides before comparing names such as languages, manifest keys or rule ids: trim, then compare
   case-insensitively (`StringComparer.OrdinalIgnoreCase`, `toLowerCase()`, `casefold()`).
2. Keep the configured spelling as the canonical value once a match is found.
3. Reject a value that matches nothing with an error that lists the accepted values.
