import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildSearchOptionsFromToolArgs,
  parseToolCall,
} from './libraryAssistant';
import {
  buildDateSearchOptionsFromToolArgs,
  localDayEndMs,
  localDayStartMs,
} from '../../../src/shared/dateRangeQuery';
import type { PersonWithStats } from '../../../src/shared/types';

const PEOPLE: PersonWithStats[] = [
  { id: 'p1', name: 'Sarah', photoCount: 42, faceCount: 40, createdAt: 0 },
  { id: 'p2', name: 'Mom', photoCount: 10, faceCount: 8, createdAt: 0 },
];

describe('parseToolCall', () => {
  it('parses JSON tool call from model output', () => {
    const call = parseToolCall('{"tool":"searchPhotos","args":{"search":"beach"}}');
    assert.equal(call?.tool, 'searchPhotos');
    assert.equal(call?.args.search, 'beach');
  });

  it('returns null for invalid JSON', () => {
    assert.equal(parseToolCall('not json'), null);
  });
});

describe('buildSearchOptionsFromToolArgs', () => {
  it('maps person names to ids', () => {
    const opts = buildSearchOptionsFromToolArgs(
      { personNames: ['Sarah'], search: 'beach' },
      PEOPLE,
    );
    assert.ok(!('error' in opts));
    assert.deepEqual(opts.personIds, ['p1']);
    assert.equal(opts.search, 'beach');
  });

  it('applies scope location ids', () => {
    const opts = buildSearchOptionsFromToolArgs({}, PEOPLE, ['loc1']);
    assert.ok(!('error' in opts));
    assert.deepEqual(opts.locationIds, ['loc1']);
  });

  it('caps limit at 200', () => {
    const opts = buildSearchOptionsFromToolArgs({ limit: 999 }, PEOPLE);
    assert.ok(!('error' in opts));
    assert.equal(opts.limit, 200);
  });
});

describe('buildDateSearchOptionsFromToolArgs', () => {
  it('maps year/month to ms range', () => {
    const opts = buildDateSearchOptionsFromToolArgs({ year: 2021, month: 12 }, ['loc1']);
    assert.ok(!('error' in opts));
    assert.equal(opts.dateFromMs, localDayStartMs(2021, 12, 1));
    assert.equal(opts.dateToMs, localDayEndMs(2021, 12, 31));
    assert.deepEqual(opts.locationIds, ['loc1']);
  });
});
