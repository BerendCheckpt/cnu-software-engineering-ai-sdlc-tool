/**
 * A `to_tsquery` text matching any of the terms as a prefix. Each term is a quoted lexeme with quotes and
 * backslashes escaped, so a term is never read as query syntax. The query itself is always sent as a parameter.
 */
export function tsqueryAnyOf(terms: string[]): string | undefined {
  const lexemes = [...new Set(terms)].filter(Boolean)
    .map((t) => `'${t.replaceAll("\\", "\\\\").replaceAll("'", "''")}':*`);
  return lexemes.length ? lexemes.join(" | ") : undefined;
}
