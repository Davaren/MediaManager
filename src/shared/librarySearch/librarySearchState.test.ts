import { describe, expect, it } from 'vitest';
import { defaultLibrarySearchState, normalizeLibrarySearchState } from './librarySearchState';

describe('normalizeLibrarySearchState', () => {
  it('drops prior filters not present in the next query', () => {
    const next = normalizeLibrarySearchState({
      search: 'beach',
    });

    expect(next.search).toBe('beach');
    expect(next.personIds).toBeUndefined();
    expect(next.hideNsfw).toBeUndefined();
    expect(next.groupBy).toBeUndefined();
    expect(next.kind).toBe('all');
    expect(next.sort).toBe('date-desc');
  });
});
