import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { queryPhotos } from '../../src/shared/photosQuery';
import type { PhotoSummary } from '../../src/shared/types';

function photo(partial: Partial<PhotoSummary> & Pick<PhotoSummary, 'id' | 'name' | 'ext' | 'kind'>): PhotoSummary {
  return {
    size: 1,
    mtimeMs: 1,
    locationId: 'loc',
    ...partial,
  };
}

describe('queryPhotos live photo companions', () => {
  const library: PhotoSummary[] = [
    photo({
      id: 'still',
      name: 'a.heic',
      ext: '.heic',
      kind: 'photo',
      isLivePhoto: true,
      livePhotoRole: 'primary',
      livePhotoCompanionId: 'motion',
    }),
    photo({
      id: 'motion',
      name: 'b.mov',
      ext: '.mov',
      kind: 'video',
      livePhotoRole: 'companion',
      livePhotoCompanionId: 'still',
    }),
    photo({ id: 'plain', name: 'c.jpg', ext: '.jpg', kind: 'photo' }),
  ];

  it('hides companion videos by default', () => {
    const result = queryPhotos(library, { groupBy: 'none' }) as PhotoSummary[];
    assert.deepEqual(
      result.map((p) => p.id),
      ['still', 'plain'],
    );
  });

  it('shows companions when hideLivePhotoCompanions is false', () => {
    const result = queryPhotos(library, {
      groupBy: 'none',
      hideLivePhotoCompanions: false,
    }) as PhotoSummary[];
    assert.deepEqual(
      result.map((p) => p.id),
      ['still', 'motion', 'plain'],
    );
  });
});
