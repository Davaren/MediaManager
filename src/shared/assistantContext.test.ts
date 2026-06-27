import { describe, expect, it } from 'vitest';
import {
  buildAssistantScreenContext,
  formatAssistantContextLabel,
  scopeLocationIdsFromContext,
  type AssistantContextInput,
} from './assistantContext';
import type { ManagedLocation, PersonWithStats } from './types';
import { defaultLibrarySearchState } from './librarySearch';

const LOCATIONS: ManagedLocation[] = [
  { id: 'loc1', path: '/photos', label: 'Mom backup', kind: 'folder', addedAt: 0 },
];

const PEOPLE: PersonWithStats[] = [
  { id: 'p1', name: 'Sarah', photoCount: 10, faceCount: 8, createdAt: 0 },
];

function baseInput(overrides: Partial<AssistantContextInput> = {}): AssistantContextInput {
  const { searchQuery, personFilters, librarySearchState: stateOverride, ...rest } = overrides;
  const librarySearchState = {
    ...defaultLibrarySearchState(),
    ...stateOverride,
    ...(searchQuery ? { search: searchQuery, rawInput: searchQuery } : {}),
    ...(personFilters?.length ? { personIds: personFilters } : {}),
  };
  return {
    contentNavLeafId: 'all',
    locationFilter: 'all',
    locations: LOCATIONS,
    personFilters: personFilters ?? [],
    personMatch: 'any',
    tagFilters: [],
    hasFacesFilter: false,
    kindFilter: 'all',
    selectedIds: [],
    previewPhotoId: null,
    lightboxPhotoId: null,
    editorPhotoId: null,
    similarFilter: null,
    aiHubTab: 'people',
    people: PEOPLE,
    phoneBrowser: null,
    getPhotoName: (id) => (id === 'photo1' ? 'beach.jpg' : undefined),
    ...rest,
    librarySearchState,
  };
}

describe('buildAssistantScreenContext', () => {
  it('detects library browse with filters', () => {
    const ctx = buildAssistantScreenContext(
      baseInput({
        contentNavLeafId: 'loc:loc1',
        locationFilter: 'loc1',
        searchQuery: 'beach',
        personFilters: ['p1'],
      }),
    );
    expect(ctx.screen).toBe('library');
    expect(ctx.screenLabel).toBe('Browse · Mom backup');
    expect(ctx.locationId).toBe('loc1');
    expect(ctx.filters?.search).toBe('beach');
    expect(ctx.filters?.personName).toBe('Sarah');
  });

  it('prioritizes lightbox focus over preview and selection', () => {
    const ctx = buildAssistantScreenContext(
      baseInput({
        lightboxPhotoId: 'photo1',
        previewPhotoId: 'photo2',
        selectedIds: ['photo3'],
      }),
    );
    expect(ctx.screen).toBe('lightbox');
    expect(ctx.focusPhotoId).toBe('photo1');
    expect(ctx.focusPhotoName).toBe('beach.jpg');
  });

  it('uses editor photo when editor is open', () => {
    const ctx = buildAssistantScreenContext(
      baseInput({
        editorPhotoId: 'photo1',
        lightboxPhotoId: null,
      }),
    );
    expect(ctx.screen).toBe('editor');
    expect(ctx.focusPhotoId).toBe('photo1');
  });

  it('caps selected photo ids at 20', () => {
    const ids = Array.from({ length: 25 }, (_, i) => `id-${i}`);
    const ctx = buildAssistantScreenContext(baseInput({ selectedIds: ids }));
    expect(ctx.selectedPhotoIds).toHaveLength(20);
  });

  it('includes people tab and person detail', () => {
    const ctx = buildAssistantScreenContext(
      baseInput({
        contentNavLeafId: 'people',
        aiHubTab: 'review',
        selectedPersonId: 'p1',
      }),
    );
    expect(ctx.screen).toBe('people');
    expect(ctx.peopleTab).toBe('review');
    expect(ctx.personId).toBe('p1');
    expect(ctx.personName).toBe('Sarah');
  });

  it('prefers person-detail selection when drilled into a person on People screen', () => {
    const ctx = buildAssistantScreenContext(
      baseInput({
        contentNavLeafId: 'people',
        selectedPersonId: 'p1',
        personDetailSelectedIds: ['person-photo'],
        selectedIds: ['library-photo'],
      }),
    );
    expect(ctx.selectedPhotoIds).toEqual(['person-photo']);
    expect(ctx.personId).toBe('p1');
  });

  it('uses library selection on browse when person-detail ids are absent', () => {
    const ctx = buildAssistantScreenContext(
      baseInput({
        contentNavLeafId: 'all',
        selectedIds: ['library-photo'],
        personDetailSelectedIds: ['person-photo'],
      }),
    );
    expect(ctx.selectedPhotoIds).toEqual(['library-photo']);
  });

  it('sets focus photo from person-detail single selection on People screen', () => {
    const ctx = buildAssistantScreenContext(
      baseInput({
        contentNavLeafId: 'people',
        selectedPersonId: 'p1',
        personDetailSelectedIds: ['photo1'],
        getPhotoName: (id) => (id === 'photo1' ? 'beach.jpg' : undefined),
      }),
    );
    expect(ctx.focusPhotoId).toBe('photo1');
    expect(ctx.focusPhotoName).toBe('beach.jpg');
  });

  it('scopes location from phone browser', () => {
    const ctx = buildAssistantScreenContext(
      baseInput({
        phoneBrowser: {
          location: LOCATIONS[0]!,
          category: 'messages',
          chatId: 42,
        },
      }),
    );
    expect(ctx.screen).toBe('phone');
    expect(ctx.locationId).toBe('loc1');
    expect(ctx.phoneCategory).toBe('messages');
    expect(ctx.phoneChatId).toBe(42);
  });
});

describe('scopeLocationIdsFromContext', () => {
  it('returns single location id when set', () => {
    const ctx = buildAssistantScreenContext(
      baseInput({ contentNavLeafId: 'loc:loc1', locationFilter: 'loc1' }),
    );
    expect(scopeLocationIdsFromContext(ctx)).toEqual(['loc1']);
  });

  it('returns undefined for all locations', () => {
    const ctx = buildAssistantScreenContext(baseInput());
    expect(scopeLocationIdsFromContext(ctx)).toBeUndefined();
  });
});

describe('formatAssistantContextLabel', () => {
  it('includes selection count and search', () => {
    const ctx = buildAssistantScreenContext(
      baseInput({
        contentNavLeafId: 'loc:loc1',
        locationFilter: 'loc1',
        searchQuery: 'sunset',
        selectedIds: ['a', 'b', 'c'],
      }),
    );
    const label = formatAssistantContextLabel(ctx);
    expect(label).toContain('Browse · Mom backup');
    expect(label).toContain('3 selected');
    expect(label).toContain('"sunset"');
  });

  it('shows photo name for single person-detail selection', () => {
    const ctx = buildAssistantScreenContext(
      baseInput({
        contentNavLeafId: 'people',
        selectedPersonId: 'p1',
        personDetailSelectedIds: ['photo1'],
        getPhotoName: (id) => (id === 'photo1' ? 'beach.jpg' : undefined),
      }),
    );
    const label = formatAssistantContextLabel(ctx);
    expect(label).toContain('People · Sarah');
    expect(label).toContain('beach.jpg');
  });
});
