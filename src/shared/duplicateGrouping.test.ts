import { describe, it, expect } from 'vitest';
import {
  adjacentBucketKeys,
  computeDhashFromGrayscaleBuffer,
  dhashHexToInt,
  dhashIntToHex,
  hammingDistanceHex,
  hammingDistanceInt,
} from './dhashCodec';
import {
  buildExactDuplicateGroups,
  buildSimilarDuplicateGroups,
} from './duplicateGrouping';

describe('dhashCodec', () => {
  it('round-trips dhash hex', () => {
    const hex = '0000ffff0000ffff';
    expect(dhashIntToHex(dhashHexToInt(hex))).toBe(hex);
  });

  it('hamming distance is zero for identical hashes', () => {
    expect(hammingDistanceHex('abc0000000000001', 'abc0000000000001')).toBe(0);
    expect(hammingDistanceInt(dhashHexToInt('abc0000000000001'), dhashHexToInt('abc0000000000001'))).toBe(0);
  });

  it('computeDhashFromGrayscaleBuffer produces 64-bit hex', () => {
    const buf = new Uint8Array(9 * 8);
    for (let i = 0; i < buf.length; i++) buf[i] = i % 256;
    const hex = computeDhashFromGrayscaleBuffer(buf);
    expect(hex).toHaveLength(16);
  });

  it('adjacent bucket keys wrap', () => {
    const keys = adjacentBucketKeys('fff');
    expect(keys).toContain('000');
    expect(keys).toContain('ffe');
    expect(keys).toContain('fff');
  });
});

describe('buildExactDuplicateGroups', () => {
  it('groups sha256 duplicates only', () => {
    const bySha = new Map([
      ['aaa', ['p1', 'p2']],
      ['bbb', ['p3']],
    ]);
    const { groups, inExactGroup } = buildExactDuplicateGroups(bySha);
    expect(groups).toHaveLength(1);
    expect(groups[0].type).toBe('exact');
    expect([...groups[0].photoIds].sort()).toEqual(['p1', 'p2']);
    expect(inExactGroup.has('p1')).toBe(true);
    expect(inExactGroup.has('p2')).toBe(true);
  });
});

describe('buildSimilarDuplicateGroups', () => {
  it('clusters via dhashInt without hex strings', () => {
    const base = dhashHexToInt('abc0000000000000');
    const near = dhashHexToInt('abc0000000000001');
    const groups = buildSimilarDuplicateGroups(
      [
        { id: 'a', dhashInt: Number(base), kind: 'photo' },
        { id: 'b', dhashInt: Number(near), kind: 'photo' },
      ],
      new Map<string, string[]>(),
      new Set<string>(),
      2,
    );
    expect(groups).toHaveLength(1);
    expect([...groups[0].photoIds].sort()).toEqual(['a', 'b']);
  });

  it('clusters visually similar photos via bucket pruning', () => {
    const base = 'abc0000000000000';
    const near = 'abc0000000000001';
    const far = 'fff0000000000000';
    const groups = buildSimilarDuplicateGroups(
      [
        { id: 'a', dhash: base, kind: 'photo' },
        { id: 'b', dhash: near, kind: 'photo' },
        { id: 'c', dhash: far, kind: 'photo' },
      ],
      new Map<string, string[]>(),
      new Set<string>(),
      2,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].type).toBe('similar');
    expect([...groups[0].photoIds].sort()).toEqual(['a', 'b']);
  });

  it('skips similar group when it only expands a full exact sha cluster', () => {
    const sha = 'samehash';
    const dhash = 'abc0000000000000';
    const bySha = new Map([[sha, ['p1', 'p2']]]);
    const inExactGroup = new Set(['p1', 'p2']);
    const groups = buildSimilarDuplicateGroups(
      [
        { id: 'p1', sha256: sha, dhash, kind: 'photo' },
        { id: 'p2', sha256: sha, dhash, kind: 'photo' },
      ],
      bySha,
      inExactGroup,
      10,
    );
    expect(groups).toHaveLength(0);
  });

  it('skips invalid dhashInt representatives', () => {
    const groups = buildSimilarDuplicateGroups(
      [
        { id: 'a', dhashInt: Number.NaN, kind: 'photo' },
        { id: 'b', dhashInt: Number(dhashHexToInt('abc0000000000001')), kind: 'photo' },
      ],
      new Map<string, string[]>(),
      new Set<string>(),
      2,
    );
    expect(groups).toHaveLength(0);
  });
});
