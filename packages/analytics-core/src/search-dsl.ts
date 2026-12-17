export interface ParsedSearchQuery {
  readonly includeTerms: readonly string[];
  readonly excludeTerms: readonly string[];
  readonly fieldFilters: readonly { readonly column: string; readonly value: string }[];
}

export function parseSearchQuery(
  raw: string,
  fieldAliases: Record<string, string>,
): ParsedSearchQuery {
  const includeTerms: string[] = [];
  const excludeTerms: string[] = [];
  const fieldFilters: { readonly column: string; readonly value: string }[] = [];

  const tokens = raw
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);

  for (const token of tokens) {
    if (token.startsWith('-') && token.length > 1) {
      excludeTerms.push(token.slice(1));
      continue;
    }

    const colonIndex = token.indexOf(':');
    if (colonIndex > 0 && colonIndex < token.length - 1) {
      const alias = token.slice(0, colonIndex);
      const value = token.slice(colonIndex + 1);
      const column = fieldAliases[alias] ?? fieldAliases[alias.toLowerCase()];
      if (column) {
        fieldFilters.push({ column, value });
        continue;
      }
    }

    includeTerms.push(token);
  }

  return { includeTerms, excludeTerms, fieldFilters };
}
