import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { intersectSets, unionSets } from './filterIndex';

describe('filterIndex set helpers', () => {
  it('intersects sets by smallest first', () => {
    const result = intersectSets([new Set(['a', 'b', 'c']), new Set(['b', 'c']), new Set(['c', 'd'])]);
    assert.deepEqual([...result], ['c']);
  });

  it('unions sets', () => {
    const result = unionSets([new Set(['a']), new Set(['b', 'c'])]);
    assert.deepEqual([...result].sort(), ['a', 'b', 'c']);
  });

  it('returns empty intersection for empty input', () => {
    assert.equal(intersectSets([]).size, 0);
  });
});
