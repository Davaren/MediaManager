import { describe, expect, it } from 'vitest';
import {
  filterHiddenLivePhotoCompanionIds,
  primaryLivePhotoViewId,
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

  it('returns same id for primary and normal photos', () => {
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
});
