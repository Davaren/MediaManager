import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { parseVideoContentIdentifier } from './livePhotoMetadata';
import {
  buildBackupPathIndex,
  linkLivePhotosForLocation,
  normalizeBackupMediaPath,
} from './livePhotoLink';
import { HashStore } from './hashStore';
import { createPhotoIndex } from './catalogStores';
import { resetLibraryDbForTests } from './library/libraryDb';
import { resetLibraryInitForTests } from './library/init';
import { resetCatalogStoresForTests } from './catalogStores';
import type { PhotoIndex } from './store';
import type { PhotoRecord } from '../../src/shared/types';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { configurePaths } from './paths';
import { initWritableSqliteBackend } from './sqlite/writableDb';

before(async () => {
  await initWritableSqliteBackend();
});

function makeIndex(): PhotoIndex {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-livephoto-'));
  configurePaths({ userDataDir: tmpDir });
  resetLibraryDbForTests();
  resetLibraryInitForTests();
  resetCatalogStoresForTests();
  return createPhotoIndex(new HashStore());
}

function upsert(
  index: PhotoIndex,
  partial: Partial<PhotoRecord> & Pick<PhotoRecord, 'id' | 'path' | 'locationId' | 'name' | 'ext' | 'kind'>,
): void {
  index.upsert({
    size: 1000,
    mtimeMs: 1_700_000_000_000,
    ...partial,
  });
}

describe('parseVideoContentIdentifier', () => {
  it('reads com.apple.quicktime.content.identifier from ffmpeg stderr', () => {
    const stderr = `
      Metadata:
        com.apple.quicktime.content.identifier : F906FE4C-506A-4F85-B9BE-5F862ED06C90
    `;
    assert.equal(
      parseVideoContentIdentifier(stderr),
      'F906FE4C-506A-4F85-B9BE-5F862ED06C90',
    );
  });

  it('reads generic ContentIdentifier tag', () => {
    const stderr = 'ContentIdentifier : dbda7f31-8133-4e79-8a2e-35624c26eabb';
    assert.equal(
      parseVideoContentIdentifier(stderr),
      'DBDA7F31-8133-4E79-8A2E-35624C26EABB',
    );
  });
});

describe('linkLivePhotosForLocation', () => {
  it('pairs still and video sharing a cached content id in the same location', async () => {
    const index = makeIndex();
    const locationId = 'loc-1';
    const contentId = 'F906FE4C-506A-4F85-B9BE-5F862ED06C90';

    upsert(index, {
      id: 'still-1',
      path: 'D:/photos/a.heic',
      locationId,
      name: 'a.heic',
      ext: '.heic',
      kind: 'photo',
      livePhotoContentId: contentId,
    });
    upsert(index, {
      id: 'video-1',
      path: 'D:/photos/totally-different.mov',
      locationId,
      name: 'totally-different.mov',
      ext: '.mov',
      kind: 'video',
      livePhotoContentId: contentId,
    });

    const linked = await linkLivePhotosForLocation(locationId, index);
    assert.equal(linked, 1);

    const still = index.get('still-1');
    const video = index.get('video-1');
    assert.equal(still?.isLivePhoto, true);
    assert.equal(still?.livePhotoRole, 'primary');
    assert.equal(still?.livePhotoCompanionId, 'video-1');
    assert.equal(video?.livePhotoRole, 'companion');
    assert.equal(video?.livePhotoCompanionId, 'still-1');
    assert.equal(video?.isLivePhoto, undefined);
  });

  it('does not pair across locations with the same content id', async () => {
    const index = makeIndex();
    const contentId = 'F906FE4C-506A-4F85-B9BE-5F862ED06C90';

    upsert(index, {
      id: 'still-a',
      path: 'D:/a/a.heic',
      locationId: 'loc-a',
      name: 'a.heic',
      ext: '.heic',
      kind: 'photo',
      livePhotoContentId: contentId,
    });
    upsert(index, {
      id: 'video-b',
      path: 'D:/b/b.mov',
      locationId: 'loc-b',
      name: 'b.mov',
      ext: '.mov',
      kind: 'video',
      livePhotoContentId: contentId,
    });

    await linkLivePhotosForLocation('loc-a', index);
    await linkLivePhotosForLocation('loc-b', index);

    assert.equal(index.get('still-a')?.livePhotoRole, undefined);
    assert.equal(index.get('video-b')?.livePhotoRole, undefined);
  });

  it('clears stale companion role when pair is broken', async () => {
    const index = makeIndex();
    const locationId = 'loc-1';

    upsert(index, {
      id: 'still-1',
      path: 'D:/photos/a.heic',
      locationId,
      name: 'a.heic',
      ext: '.heic',
      kind: 'photo',
      isLivePhoto: true,
      livePhotoRole: 'primary',
      livePhotoCompanionId: 'video-1',
      livePhotoContentId: 'OLD-ID',
    });
    upsert(index, {
      id: 'video-1',
      path: 'D:/photos/b.mov',
      locationId,
      name: 'b.mov',
      ext: '.mov',
      kind: 'video',
      livePhotoRole: 'companion',
      livePhotoCompanionId: 'still-1',
      livePhotoContentId: 'OTHER-ID',
    });

    await linkLivePhotosForLocation(locationId, index);

    assert.equal(index.get('still-1')?.livePhotoRole, undefined);
    assert.equal(index.get('video-1')?.livePhotoRole, undefined);
  });
});

describe('buildBackupPathIndex', () => {
  it('normalizes backup relative paths for lookup', () => {
    const records: PhotoRecord[] = [
      {
        id: 'p1',
        path: '/blob',
        locationId: 'loc',
        name: 'IMG_0001.HEIC',
        ext: '.heic',
        kind: 'photo',
        size: 1,
        mtimeMs: 1,
        backupRef: {
          fileID: 'abc',
          relativePath: 'Media/DCIM/100APPLE/IMG_0001.HEIC',
          domain: 'CameraRollDomain',
        },
      },
    ];
    const map = buildBackupPathIndex(records);
    assert.equal(
      map.get(normalizeBackupMediaPath('media/dcim/100apple/img_0001.heic')),
      'p1',
    );
  });
});
