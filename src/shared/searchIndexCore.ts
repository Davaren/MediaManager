import type { SearchFieldTexts } from './searchIndex';

export type { SearchFieldTexts };

export function extractSearchTokens(text: string, options?: { includeTrigrams?: boolean }): string[] {
  const lower = text.toLowerCase();
  const tokens = new Set<string>();
  for (const word of lower.split(/\W+/)) {
    if (word.length >= 2) tokens.add(word);
  }
  if (options?.includeTrigrams) {
    for (let i = 0; i <= lower.length - 3; i++) {
      tokens.add(lower.slice(i, i + 3));
    }
  }
  return [...tokens];
}

export function buildSearchTokensFromFields(
  fields: SearchFieldTexts,
  options?: { trigramFieldIndexes?: number[] },
): string[] {
  const tokens = new Set<string>();
  fields.forEach((field, index) => {
    const useTrigrams = options?.trigramFieldIndexes?.includes(index) ?? false;
    for (const token of extractSearchTokens(field, { includeTrigrams: useTrigrams })) {
      tokens.add(token);
    }
  });
  return [...tokens];
}

export function fieldsMatchSearchToken(fields: SearchFieldTexts, token: string): boolean {
  return fields.some((field) => field.includes(token));
}

export function fieldsMatchSearchQuery(fields: SearchFieldTexts, query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;
  const tokens = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.every((token) => fieldsMatchSearchToken(fields, token));
}

export function tokenizeQuery(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
}

/** FTS5 AND query — each token must appear as a whole word. */
export function toFtsMatchQuery(userQuery: string): string {
  const tokens = tokenizeQuery(userQuery);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t.replace(/"/g, '""')}"`).join(' AND ');
}
