import { describe, expect, it } from 'vitest';
import { isMobileFirstLevelStackState } from './mobileNavDepth';

describe('isMobileFirstLevelStackState', () => {
  it('returns true for a single root NavMenu section', () => {
    expect(
      isMobileFirstLevelStackState({
        index: 0,
        routes: [{ name: 'NavMenu', params: { path: ['browse'] } }],
      }),
    ).toBe(true);
  });

  it('returns false for nested browse NavMenu paths', () => {
    expect(
      isMobileFirstLevelStackState({
        index: 0,
        routes: [{ name: 'NavMenu', params: { path: ['browse', 'loc:root'] } }],
      }),
    ).toBe(false);
  });

  it('returns true for section menu followed by a content screen', () => {
    expect(
      isMobileFirstLevelStackState({
        index: 1,
        routes: [
          { name: 'NavMenu', params: { path: ['tools'] } },
          { name: 'Tool', params: { tool: 'duplicates' } },
        ],
      }),
    ).toBe(true);
  });

  it('returns false when content opens from a nested browse menu', () => {
    expect(
      isMobileFirstLevelStackState({
        index: 1,
        routes: [
          { name: 'NavMenu', params: { path: ['browse', 'loc:parent'] } },
          { name: 'Library', params: { locationId: 'child', title: 'Child' } },
        ],
      }),
    ).toBe(false);
  });
});
