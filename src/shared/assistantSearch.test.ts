import { describe, expect, it } from 'vitest';
import {
  formatSearchReply,
  formatRequestPhotosReply,
  formatPersonFilteredZeroReply,
  extractPersonNamesFromGenerationMessage,
  parseGenerationRequestMessage,
  fuzzySuggestPersonNames,
  isClearSessionIntent,
  isHideNsfwIntent,
  isNsfwOnlyIntent,
  isSearchIntent,
  mergeSearchFilters,
  resolvePersonNames,
} from './assistantSearch';
import { parseRelativeDateRange } from './dateRangeQuery';
import { localDayEndMs, localDayStartMs } from './dateRangeQuery';
import type { PersonWithStats } from './types';

const PEOPLE: PersonWithStats[] = [
  { id: 'p1', name: 'Darren', photoCount: 42, faceCount: 40, createdAt: 0 },
  { id: 'p2', name: 'Daren', photoCount: 2, faceCount: 2, createdAt: 0 },
  { id: 'p3', name: 'Sarah', photoCount: 10, faceCount: 8, createdAt: 0 },
  { id: 'p4', name: 'Tammara', photoCount: 25, faceCount: 20, createdAt: 0 },
  { id: 'p5', name: 'Bethany Gatlin', photoCount: 30, faceCount: 25, createdAt: 0 },
];

describe('parseRelativeDateRange', () => {
  const ref = new Date(2025, 5, 15);

  it('parses last year', () => {
    const r = parseRelativeDateRange('last year', ref);
    expect(r?.dateFromMs).toBe(localDayStartMs(2024, 1, 1));
    expect(r?.dateToMs).toBe(localDayEndMs(2024, 12, 31));
  });

  it('parses this month', () => {
    const r = parseRelativeDateRange('this month', ref);
    expect(r?.dateFromMs).toBe(localDayStartMs(2025, 6, 1));
    expect(r?.dateToMs).toBe(localDayEndMs(2025, 6, 30));
  });

  it('parses today', () => {
    const r = parseRelativeDateRange('today', ref);
    expect(r?.dateFromMs).toBe(localDayStartMs(2025, 6, 15));
    expect(r?.dateToMs).toBe(localDayEndMs(2025, 6, 15));
  });
});

describe('formatSearchReply', () => {
  it('includes person name in summary', () => {
    const reply = formatSearchReply({ personIds: ['p1'] }, 42, PEOPLE);
    expect(reply).toContain('42');
    expect(reply).toContain('Darren');
  });

  it('formats count-only replies', () => {
    const reply = formatSearchReply({ personIds: ['p1'] }, 42, PEOPLE, true);
    expect(reply).toMatch(/^You have 42/);
  });
});

describe('formatPersonFilteredZeroReply', () => {
  it('explains when person has library-wide photos but filters match none', () => {
    const reply = formatPersonFilteredZeroReply(
      { personIds: ['p1'], kind: 'photo', locationIds: ['loc-b'] },
      PEOPLE,
      [{ id: 'loc-b', path: '/b', label: 'Folder B' }],
    );
    expect(reply).toContain('Darren');
    expect(reply).toContain('42');
    expect(reply).toContain('Folder B');
  });
});

describe('formatRequestPhotosReply', () => {
  it('reports returned count and total', () => {
    const reply = formatRequestPhotosReply({ personIds: ['p1'] }, 12, 5, 5, PEOPLE);
    expect(reply).toContain('Returning 5');
    expect(reply).toContain('Darren');
  });

  it('notes when fewer matches than requested', () => {
    const reply = formatRequestPhotosReply({ personIds: ['p1'] }, 2, 5, 2, PEOPLE);
    expect(reply).toContain('Returning 2 of 2');
    expect(reply).toContain('5 requested');
  });
});

describe('fuzzySuggestPersonNames', () => {
  it('suggests close names', () => {
    const suggestions = fuzzySuggestPersonNames('Darrn', PEOPLE);
    expect(suggestions).toContain('Darren');
  });
});

describe('isSearchIntent', () => {
  it('detects photo search phrases', () => {
    expect(isSearchIntent('photos of Darren', PEOPLE)).toBe(true);
    expect(isSearchIntent('hello there', PEOPLE)).toBe(false);
  });
});

describe('mergeSearchFilters multi-turn', () => {
  it('keeps Darren when refining dates', () => {
    const merged = mergeSearchFilters(
      'all dates',
      {},
      { lastSearchFilters: { personIds: ['p1'] }, lastUserIntent: 'photos of Darren' },
      PEOPLE,
    );
    expect(merged.personIds).toEqual(['p1']);
    expect(merged.clearDate).toBe(true);
  });

  it('extracts person from photos-of message when model omits personNames', () => {
    const merged = mergeSearchFilters('photos of Darren', { count: 20 }, undefined, PEOPLE);
    expect(merged.personIds).toEqual(['p1']);
  });

  it('resolves pending person disambiguation on follow-up', () => {
    const merged = mergeSearchFilters(
      'photos of Sarah',
      { count: 10 },
      {
        pendingPersonDisambiguation: {
          query: 'sara',
          options: [
            { id: 'p3', name: 'Sarah' },
            { id: 'p9', name: 'Sara' },
          ],
        },
      },
      PEOPLE,
    );
    expect(merged.personIds).toEqual(['p3']);
  });

  it('switches person on new photos-of search without inheriting prior filters', () => {
    const merged = mergeSearchFilters(
      'photos of Tammara',
      {},
      {
        lastSearchFilters: {
          personIds: ['p1'],
          search: 'beach',
          tags: ['sunset'],
          kind: 'photo',
        },
        lastUserIntent: 'photos of Darren',
      },
      PEOPLE,
    );
    expect(merged.personIds).toEqual(['p4']);
    expect(merged.search).toBeUndefined();
    expect(merged.tags).toBeUndefined();
    expect(merged.kind).toBe('photo');
  });

  it('does not treat photos-of as a refinement that inherits session person', () => {
    const merged = mergeSearchFilters(
      'photos of Tammara',
      {},
      { lastSearchFilters: { personIds: ['p1'] }, lastUserIntent: 'photos of Darren' },
      PEOPLE,
    );
    expect(merged.personIds).toEqual(['p4']);
  });

  it('inherits Darren on photos only refinement', () => {
    const merged = mergeSearchFilters(
      'photos only',
      {},
      { lastSearchFilters: { personIds: ['p1'] }, lastUserIntent: 'photos of Darren' },
      PEOPLE,
    );
    expect(merged.personIds).toEqual(['p1']);
    expect(merged.kind).toBe('photo');
  });

  it('uses AND for multi-person and lists even when model sends personMatch any', () => {
    const merged = mergeSearchFilters(
      'photos of Darren and Tammara',
      { personIds: ['p1', 'p4'], personMatch: 'any' },
      undefined,
      PEOPLE,
    );
    expect(merged.personIds).toEqual(['p1', 'p4']);
    expect(merged.personMatch).toBe('all');
  });

  it('keeps OR when message uses or', () => {
    const merged = mergeSearchFilters(
      'photos of Darren or Tammara',
      { personIds: ['p1', 'p4'], personMatch: 'all' },
      undefined,
      PEOPLE,
    );
    expect(merged.personMatch).toBe('any');
  });
});

describe('resolvePersonNames', () => {
  it('resolves Darren exactly', () => {
    const r = resolvePersonNames(['Darren'], PEOPLE);
    expect(r.ids).toEqual(['p1']);
    expect(r.unresolved).toEqual([]);
  });

  it('prefers closest partial match for sara vs Sarah', () => {
    const people: PersonWithStats[] = [
      { id: 'sara', name: 'Sara', photoCount: 5, faceCount: 5, createdAt: 0 },
      { id: 'sarah', name: 'Sarah', photoCount: 10, faceCount: 8, createdAt: 0 },
    ];
    const r = resolvePersonNames(['sara'], people);
    expect(r.ids).toEqual(['sara']);
    expect(r.ambiguous).toEqual([]);
  });

  it('matches first name when model sends a full name', () => {
    const r = resolvePersonNames(['Tammara Gatlin'], PEOPLE);
    expect(r.ids).toEqual(['p4']);
    expect(r.unresolved).toEqual([]);
  });
});

describe('extractPersonNamesFromGenerationMessage', () => {
  it('extracts person from create-a-picture prompts', () => {
    expect(
      extractPersonNamesFromGenerationMessage('create a picture of Tammara at the beach', PEOPLE),
    ).toEqual(['Tammara']);
    expect(
      extractPersonNamesFromGenerationMessage('generate an image of Darren on the mountain', PEOPLE),
    ).toEqual(['Darren']);
  });

  it('finds a uniquely mentioned person in the message', () => {
    expect(
      extractPersonNamesFromGenerationMessage('make Sarah look like a watercolor painting', PEOPLE),
    ).toEqual(['Sarah']);
  });

  it('resolves first name when library person has a full name', () => {
    expect(
      extractPersonNamesFromGenerationMessage(
        'create an image of bethany running cross country',
        PEOPLE,
      ),
    ).toEqual(['Bethany Gatlin']);
  });
});

describe('parseGenerationRequestMessage', () => {
  it('splits person, year filter, and scene prompt', () => {
    expect(
      parseGenerationRequestMessage('create a picture of Darren from 2002 at the beach', PEOPLE),
    ).toEqual({
      personNames: ['Darren'],
      year: 2002,
      generationPrompt: 'at the beach',
    });
  });

  it('supports relative date filters for reference photo search', () => {
    expect(
      parseGenerationRequestMessage('generate an image of Darren from last year on the mountain', PEOPLE),
    ).toEqual({
      personNames: ['Darren'],
      relativeDate: 'last year',
      generationPrompt: 'on the mountain',
    });
  });

  it('supports month and year date filters', () => {
    expect(
      parseGenerationRequestMessage('create a photo of Sarah from March 2002 at the park', PEOPLE),
    ).toEqual({
      personNames: ['Sarah'],
      year: 2002,
      month: 3,
      generationPrompt: 'at the park',
    });
  });

  it('resolves first-name-only prompts and keeps scene text as generation prompt', () => {
    expect(
      parseGenerationRequestMessage('create an image of bethany running cross country', PEOPLE),
    ).toEqual({
      personNames: ['Bethany Gatlin'],
      generationPrompt: 'running cross country',
    });
  });
});

describe('NSFW search intents', () => {
  it('detects nsfw-only requests', () => {
    expect(isNsfwOnlyIntent('show all nsfw photos')).toBe(true);
    expect(isNsfwOnlyIntent('see explicit images')).toBe(true);
    expect(isHideNsfwIntent('hide nsfw')).toBe(true);
    expect(isNsfwOnlyIntent('hide nsfw')).toBe(false);
  });

  it('sets nsfwOnly from user message when model omits it', () => {
    const merged = mergeSearchFilters('all nsfw photos', {}, undefined, []);
    expect(merged.nsfwOnly).toBe(true);
    expect(merged.search).toBeUndefined();
  });

  it('normalizes nsfw tag to nsfwOnly filter', () => {
    const merged = mergeSearchFilters('nsfw photos', { tags: ['nsfw', 'beach'] }, undefined, []);
    expect(merged.nsfwOnly).toBe(true);
    expect(merged.tags).toEqual(['beach']);
  });
});
