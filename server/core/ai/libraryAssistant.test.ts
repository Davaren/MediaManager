import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSearchOptionsFromToolArgs } from '../../../src/shared/buildSearchOptions';
import {
  mergeSearchFilters,
  resolvePersonNames,
} from '../../../src/shared/assistantSearch';
import {
  buildDateSearchOptionsFromToolArgs,
  localDayEndMs,
  localDayStartMs,
} from '../../../src/shared/dateRangeQuery';
import type { PersonWithStats } from '../../../src/shared/types';

const PEOPLE: PersonWithStats[] = [
  { id: 'p1', name: 'Sarah', photoCount: 42, faceCount: 40, createdAt: 0 },
  { id: 'p2', name: 'Mom', photoCount: 10, faceCount: 8, createdAt: 0 },
  { id: 'p3', name: 'Darren', photoCount: 156, faceCount: 150, createdAt: 0 },
  { id: 'p4', name: 'Daniel', photoCount: 5, faceCount: 4, createdAt: 0 },
  { id: 'p5', name: 'Danny', photoCount: 3, faceCount: 2, createdAt: 0 },
];

describe('resolvePersonNames', () => {
  it('maps exact person names to ids', () => {
    const result = resolvePersonNames(['Darren'], PEOPLE);
    assert.deepEqual(result.ids, ['p3']);
    assert.deepEqual(result.unresolved, []);
    assert.equal(result.ambiguous.length, 0);
  });

  it('flags unresolved names', () => {
    const result = resolvePersonNames(['Celebrity'], PEOPLE);
    assert.deepEqual(result.ids, []);
    assert.deepEqual(result.unresolved, ['Celebrity']);
  });

  it('resolves closest partial match when one person is clearly closer', () => {
    const result = resolvePersonNames(['Dan'], PEOPLE);
    assert.equal(result.ids.length, 1);
    assert.equal(result.ids[0], 'p5');
    assert.equal(result.ambiguous.length, 0);
  });
});

describe('mergeSearchFilters', () => {
  it('inherits person filter when user says all dates', () => {
    const session = {
      lastSearchFilters: { personIds: ['p3'] },
      lastUserIntent: 'photos of Darren',
    };
    const merged = mergeSearchFilters('all dates', {}, session, PEOPLE);
    assert.deepEqual(merged.personIds, ['p3']);
    assert.equal(merged.clearDate, true);
  });

  it('extracts person from message without prior session', () => {
    const merged = mergeSearchFilters('photos of Darren', {}, undefined, PEOPLE);
    assert.deepEqual(merged.personIds, ['p3']);
  });

  it('clears session on start over', () => {
    const session = {
      lastSearchFilters: { personIds: ['p3'] },
    };
    const merged = mergeSearchFilters('start over', { search: 'beach' }, session);
    assert.equal(merged.search, 'beach');
    assert.equal(merged.personIds, undefined);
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

  it('maps nsfw tag to nsfwOnly filter', () => {
    const opts = buildSearchOptionsFromToolArgs({ tags: ['nsfw'] }, PEOPLE);
    assert.ok(!('error' in opts));
    assert.equal(opts.nsfwOnly, true);
    assert.equal(opts.tags, undefined);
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

  it('parses relative dates', () => {
    const opts = buildSearchOptionsFromToolArgs({ relativeDate: 'last year' }, PEOPLE);
    assert.ok(!('error' in opts));
    const year = new Date().getFullYear() - 1;
    assert.equal(opts.dateFromMs, localDayStartMs(year, 1, 1));
    assert.equal(opts.dateToMs, localDayEndMs(year, 12, 31));
  });

  it('supports offset groupBy and backupSource', () => {
    const opts = buildSearchOptionsFromToolArgs(
      { offset: 50, groupBy: 'year', backupSource: 'camera' },
      PEOPLE,
    );
    assert.ok(!('error' in opts));
    assert.equal(opts.offset, 50);
    assert.equal(opts.groupBy, 'year');
    assert.equal(opts.backupSource, 'camera');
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
