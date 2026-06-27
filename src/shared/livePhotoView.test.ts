import { describe, expect, it } from 'vitest';
import {
  avatarCropPhotoId,
  expandLivePhotoAnalyzeIds,
  filterHiddenLivePhotoCompanionIds,
  normalizeLivePhotoSelectionId,
  normalizeLivePhotoSelectionIds,
  primaryLivePhotoForDisplay,
  primaryLivePhotoViewId,
  resolveLivePhotoBundle,
} from './livePhotoView';
import type { PhotoSummary } from './types';

function photo(partial: Partial<PhotoSummary> & Pick<PhotoSummary, 'id'>): PhotoSummary {
  return {
    locationId: 'loc',
    name: 'test.jpg',
    ext: '.jpg',
    kind: 'photo',
    size: 1,
    mtimeMs: 1,
    ...partial,
  };
}

describe('primaryLivePhotoViewId', () => {
  it('returns primary id for non-video companion rows', () => {
    expect(
      primaryLivePhotoViewId(
        photo({
          id: 'sidecar',
          livePhotoRole: 'companion',
          livePhotoCompanionId: 'still',
        }),
      ),
    ).toBe('still');
  });

  it('returns primary id for video companion rows', () => {
    expect(
      primaryLivePhotoViewId(
        photo({
          id: 'mov',
          ext: '.mov',
          kind: 'video',
          name: 'clip.MOV',
          livePhotoRole: 'companion',
          livePhotoCompanionId: 'still',
        }),
      ),
    ).toBe('still');
  });

  it('returns primary id for video rows linked to a live still without companion role', () => {
    const records = new Map<string, PhotoSummary>([
      [
        'mov',
        photo({
          id: 'mov',
          ext: '.mov',
          kind: 'video',
          name: 'clip.MOV',
          livePhotoCompanionId: 'still',
        }),
      ],
      ['still', photo({ id: 'still', isLivePhoto: true })],
    ]);

    expect(primaryLivePhotoViewId(records.get('mov'), (id) => records.get(id))).toBe('still');
  });

  it('returns same id for primary live photos and plain photos', () => {
    expect(primaryLivePhotoViewId(photo({ id: 'still', isLivePhoto: true }))).toBe('still');
    expect(primaryLivePhotoViewId(photo({ id: 'plain' }))).toBe('plain');
  });

  it('follows companion chain to the primary still when resolve is provided', () => {
    const records = new Map<string, PhotoSummary>([
      [
        'sidecar',
        photo({
          id: 'sidecar',
          livePhotoRole: 'companion',
          livePhotoCompanionId: 'still',
        }),
      ],
      ['still', photo({ id: 'still', isLivePhoto: true, livePhotoRole: 'primary' })],
    ]);

    expect(
      primaryLivePhotoViewId(records.get('sidecar'), (id) => records.get(id)),
    ).toBe('still');
  });

  it('does not ping-pong when companion metadata forms a cycle', () => {
    const records = new Map<string, PhotoSummary>([
      [
        'a',
        photo({
          id: 'a',
          livePhotoRole: 'companion',
          livePhotoCompanionId: 'b',
        }),
      ],
      [
        'b',
        photo({
          id: 'b',
          livePhotoRole: 'companion',
          livePhotoCompanionId: 'a',
        }),
      ],
    ]);

    expect(primaryLivePhotoViewId(records.get('a'), (id) => records.get(id))).toBe('a');
    expect(primaryLivePhotoViewId(records.get('b'), (id) => records.get(id))).toBe('b');
  });
});

describe('avatarCropPhotoId', () => {
  it('returns the linked still for live companion videos', () => {
    const records = new Map<string, PhotoSummary>([
      [
        'mov',
        photo({
          id: 'mov',
          ext: '.mov',
          kind: 'video',
          name: 'clip.MOV',
          livePhotoRole: 'companion',
          livePhotoCompanionId: 'still',
        }),
      ],
      ['still', photo({ id: 'still', isLivePhoto: true })],
    ]);

    expect(avatarCropPhotoId(records.get('mov'), (id) => records.get(id))).toBe('still');
    expect(avatarCropPhotoId(records.get('still'), (id) => records.get(id))).toBe('still');
  });
});

describe('filterHiddenLivePhotoCompanionIds', () => {
  const records = new Map<string, PhotoSummary>([
    ['still', photo({ id: 'still', isLivePhoto: true, livePhotoRole: 'primary' })],
    [
      'mov',
      photo({
        id: 'mov',
        ext: '.mov',
        kind: 'video',
        name: 'clip.MOV',
        livePhotoRole: 'companion',
        livePhotoCompanionId: 'still',
      }),
    ],
    ['plain', photo({ id: 'plain' })],
  ]);
  const resolve = (id: string) => records.get(id);

  it('removes companions when hide is on', () => {
    expect(filterHiddenLivePhotoCompanionIds(['still', 'mov', 'plain'], resolve, true)).toEqual([
      'still',
      'plain',
    ]);
  });

  it('keeps companions when hide is off', () => {
    expect(filterHiddenLivePhotoCompanionIds(['still', 'mov', 'plain'], resolve, false)).toEqual([
      'still',
      'mov',
      'plain',
    ]);
  });

  it('hides video rows linked to a live still without companion role', () => {
    const records = new Map<string, PhotoSummary>([
      ['still', photo({ id: 'still', isLivePhoto: true })],
      [
        'mov',
        photo({
          id: 'mov',
          ext: '.mov',
          kind: 'video',
          name: 'clip.MOV',
          livePhotoCompanionId: 'still',
        }),
      ],
      ['plain', photo({ id: 'plain' })],
    ]);
    const resolve = (id: string) => records.get(id);
    expect(filterHiddenLivePhotoCompanionIds(['still', 'mov', 'plain'], resolve, true)).toEqual([
      'still',
      'plain',
    ]);
  });
});

describe('normalizeLivePhotoSelectionIds', () => {
  const records = new Map<string, PhotoSummary>([
    ['still', photo({ id: 'still', isLivePhoto: true, livePhotoCompanionId: 'mov' })],
    [
      'mov',
      photo({
        id: 'mov',
        ext: '.mov',
        kind: 'video',
        livePhotoCompanionId: 'still',
      }),
    ],
    ['plain', photo({ id: 'plain' })],
  ]);
  const resolve = (id: string) => records.get(id);

  it('maps companion ids to the primary still and dedupes', () => {
    expect(normalizeLivePhotoSelectionIds(['still', 'mov', 'plain'], resolve)).toEqual([
      'still',
      'plain',
    ]);
  });

  it('normalizes a single companion click to the still id', () => {
    expect(normalizeLivePhotoSelectionId(records.get('mov'), 'mov', resolve)).toBe('still');
  });
});

describe('resolveLivePhotoBundle', () => {
  const records = new Map<string, PhotoSummary>([
    ['still', photo({ id: 'still', isLivePhoto: true, livePhotoCompanionId: 'mov' })],
    [
      'mov',
      photo({
        id: 'mov',
        ext: '.mov',
        kind: 'video',
        livePhotoRole: 'companion',
        livePhotoCompanionId: 'still',
      }),
    ],
    ['plain', photo({ id: 'plain' })],
  ]);
  const resolve = (id: string) => records.get(id);

  it('returns still + motion from primary row', () => {
    const bundle = resolveLivePhotoBundle(records.get('still'), resolve);
    expect(bundle?.primary.id).toBe('still');
    expect(bundle?.companion?.id).toBe('mov');
  });

  it('returns still + motion from companion row', () => {
    const bundle = resolveLivePhotoBundle(records.get('mov'), resolve);
    expect(bundle?.primary.id).toBe('still');
    expect(bundle?.companion?.id).toBe('mov');
  });

  it('returns plain photo as primary only', () => {
    const bundle = resolveLivePhotoBundle(records.get('plain'), resolve);
    expect(bundle?.primary.id).toBe('plain');
    expect(bundle?.companion).toBeUndefined();
  });
});

describe('primaryLivePhotoForDisplay', () => {
  const records = new Map<string, PhotoSummary>([
    ['still', photo({ id: 'still', isLivePhoto: true })],
    [
      'mov',
      photo({
        id: 'mov',
        ext: '.mov',
        kind: 'video',
        livePhotoRole: 'companion',
        livePhotoCompanionId: 'still',
      }),
    ],
  ]);
  const resolve = (id: string) => records.get(id);

  it('maps companion video to the still', () => {
    expect(primaryLivePhotoForDisplay(records.get('mov'), resolve)?.id).toBe('still');
  });
});

describe('expandLivePhotoAnalyzeIds', () => {
  const records = new Map<string, PhotoSummary>([
    ['still', photo({ id: 'still', isLivePhoto: true, livePhotoCompanionId: 'mov' })],
    [
      'mov',
      photo({
        id: 'mov',
        ext: '.mov',
        kind: 'video',
        livePhotoRole: 'companion',
        livePhotoCompanionId: 'still',
      }),
    ],
    ['plain', photo({ id: 'plain' })],
  ]);
  const resolve = (id: string) => records.get(id);

  it('includes both still and motion when selecting the still', () => {
    expect(expandLivePhotoAnalyzeIds(['still'], resolve).sort()).toEqual(['mov', 'still']);
  });

  it('includes both still and motion when selecting the companion', () => {
    expect(expandLivePhotoAnalyzeIds(['mov'], resolve).sort()).toEqual(['mov', 'still']);
  });

  it('leaves plain photos unchanged', () => {
    expect(expandLivePhotoAnalyzeIds(['plain'], resolve)).toEqual(['plain']);
  });
});
