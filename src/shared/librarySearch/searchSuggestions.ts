import type { PersonWithStats } from '../types';
import { fuzzySuggestPersonNames } from './personResolve';

export type SearchSuggestion =
  | { type: 'person'; id: string; label: string; sublabel?: string }
  | { type: 'tag'; label: string }
  | { type: 'recent'; label: string; query: string };

export function rankSearchSuggestions(
  query: string,
  people: PersonWithStats[],
  recentQueries: string[] = [],
  knownTags: string[] = [],
  limit = 8,
): SearchSuggestion[] {
  const q = query.trim().toLowerCase();
  const out: SearchSuggestion[] = [];

  if (q.length >= 1) {
    for (const person of people) {
      const name = person.name.toLowerCase();
      if (name.includes(q) || name.startsWith(q)) {
        out.push({
          type: 'person',
          id: person.id,
          label: person.name,
          sublabel: `${person.photoCount} items`,
        });
      }
      if (out.length >= limit) break;
    }
  }

  if (q.length >= 2) {
    for (const tag of knownTags) {
      if (tag.toLowerCase().includes(q)) {
        out.push({ type: 'tag', label: tag });
      }
      if (out.length >= limit) break;
    }
  }

  if (out.length < limit && q.length >= 2) {
    for (const name of fuzzySuggestPersonNames(q, people)) {
      const person = people.find((p) => p.name === name);
      if (person && !out.some((s) => s.type === 'person' && s.id === person.id)) {
        out.push({
          type: 'person',
          id: person.id,
          label: person.name,
          sublabel: `${person.photoCount} items`,
        });
      }
    }
  }

  if (q.length === 0) {
    for (const recent of recentQueries.slice(0, 3)) {
      out.push({ type: 'recent', label: recent, query: recent });
    }
  }

  return out.slice(0, limit);
}
