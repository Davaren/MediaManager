import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'path';
import type { PhotoRecord } from '../../src/shared/types';
import type { PhotoIndex } from './store';
import { planMoveToFolder } from './organizer';

const MANAGED_ROOT = path.resolve('D:/managed/live-photo-test');

const locations = [{ id: 'loc', path: MANAGED_ROOT, addedAt: 0 }];

function makeRecord(partial: Partial<PhotoRecord> & Pick<PhotoRecord, 'id' | 'path'>): PhotoRecord {
  return {
    locationId: 'loc',
    name: path.basename(partial.path),
    ext: path.extname(partial.path).toLowerCase(),
    kind: partial.kind ?? (partial.path.toLowerCase().endsWith('.mov') ? 'video' : 'photo'),
    size: 100,
    mtimeMs: 1,
    ...partial,
  };
}

function mockIndex(records: PhotoRecord[]): PhotoIndex {
  const map = new Map(records.map((r) => [r.id, r]));
  return {
    get: (id) => map.get(id),
  } as PhotoIndex;
}

describe('planMoveToFolder bundle planning', () => {
  it('anchors companion MOV to the primary still destination folder', () => {
    const still = makeRecord({
      id: 'still',
      path: path.join(MANAGED_ROOT, 'IMG_0001.HEIC'),
      isLivePhoto: true,
      livePhotoCompanionId: 'mov',
    });
    const mov = makeRecord({
      id: 'mov',
      path: path.join(MANAGED_ROOT, 'IMG_0001.MOV'),
      kind: 'video',
      livePhotoRole: 'companion',
      livePhotoCompanionId: 'still',
    });
    const index = mockIndex([still, mov]);
    const destDir = path.join(MANAGED_ROOT, 'nested');

    const plan = planMoveToFolder([still], destDir, locations, index);
    const stillMove = plan.moves.find((m) => m.photoId === 'still');
    const movMove = plan.moves.find((m) => m.photoId === 'mov');

    assert.ok(stillMove);
    assert.ok(movMove);
    assert.equal(path.dirname(stillMove!.to), destDir);
    assert.equal(path.dirname(movMove!.to), destDir);
    assert.equal(path.basename(movMove!.to), 'IMG_0001.MOV');
  });
});
