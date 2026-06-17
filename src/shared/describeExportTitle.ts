import type { PersonWithStats, PhotosQueryOptions } from './types';
import { describeDateRange } from './dateRangeQuery';

export function describeExportTitle(
  filters: Partial<PhotosQueryOptions>,
  people: PersonWithStats[],
): string {
  const parts: string[] = [];

  if (filters.personIds?.length) {
    const names = filters.personIds
      .map((id) => people.find((p) => p.id === id)?.name ?? id)
      .filter(Boolean);
    if (names.length > 0) {
      const joiner = filters.personMatch === 'all' ? ' and ' : ' or ';
      parts.push(names.join(joiner));
    }
  }

  if (filters.dateFromMs !== undefined || filters.dateToMs !== undefined) {
    parts.push(describeDateRange(filters));
  }

  if (filters.tags?.length) {
    parts.push(filters.tags.join(' + '));
  }

  if (filters.search?.trim()) {
    parts.push(`"${filters.search.trim()}"`);
  }

  if (parts.length > 0) return parts.join(' · ');
  return 'Library export';
}
