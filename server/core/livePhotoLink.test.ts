import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileContainsContentId, parseVideoContentIdentifier } from './livePhotoMetadata';
import {
  buildBackupPathIndex,
  linkLivePhotosForLocation,
  normalizeBackupMediaPath,
  stillMatchesVideoFrameDhashes,
} from './livePhotoLink';
import { HashStore } from './hashStore';
import type { PhotoIndex } from './store';
import type { PhotoRecord } from '../../src/shared/types';

function makeMemoryIndex(): PhotoIndex {
  const records = new Map<string, PhotoRecord>();
  const hashStore = {
    get: () => undefined,
    set: () => {},
    delete: () => {},
    clearHashesForPhoto: () => {},
  } as unknown as HashStore;
  return {
    hashStore,
    getRevision: () => 0,
    get: (id) => records.get(id),
    upsert: (record) => {
      records.set(record.id, { ...record });
    },
    remove: (id) => {
      records.delete(id);
    },
    removeByLocation: (locationId) => {
      for (const [id, record] of records) {
        if (record.locationId === locationId) records.delete(id);
      }
    },
    all: () => [...records.values()],
    allSummaries: () => [],
    forEachByLocation: (locationId, fn) => {
      for (const record of records.values()) {
        if (record.locationId === locationId) fn({ ...record });
      }
    },
    getIdsByLocation: (locationId) =>
      [...records.values()].filter((record) => record.locationId === locationId).map((r) => r.id),
    getLocationCounts: () => ({ total: records.size, byLocation: {} }),
    sync: () => ({ revision: 0, added: [], updated: [], removed: [] }),
    getChangesSince: () => [],
    setHasEditsFn: () => {},
    setGetMetadataFn: () => {},
    flush: () => {},
  };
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

const acceptBasenameSimilarity = {
  verifyBasenameSimilarity: async () => true,
};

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

describe('stillMatchesVideoFrameDhashes', () => {
  it('matches when still dhash equals a sample frame dhash', () => {
    const dhash = 'abc0000000000000';
    assert.equal(stillMatchesVideoFrameDhashes(dhash, [dhash]), true);
  });

  it('matches when still dhash is within the default threshold', () => {
    assert.equal(
      stillMatchesVideoFrameDhashes('abc0000000000000', ['abc0000000000001']),
      true,
    );
  });

  it('rejects when all frame dhashes are too far apart', () => {
    assert.equal(
      stillMatchesVideoFrameDhashes('abc0000000000000', ['fff0000000000000']),
      false,
    );
  });
});

describe('linkLivePhotosForLocation', () => {
  it('pairs still and video sharing a cached content id in the same location', async () => {
    const index = makeMemoryIndex();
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
    const index = makeMemoryIndex();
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

  it('pairs still and video by matching basename when content id is absent', async () => {
    const index = makeMemoryIndex();
    const locationId = 'loc-basename';

    upsert(index, {
      id: 'still-base',
      path: 'D:/photos/roll/IMG_0042.HEIC',
      locationId,
      name: 'IMG_0042.HEIC',
      ext: '.heic',
      kind: 'photo',
    });
    upsert(index, {
      id: 'video-base',
      path: 'D:/photos/roll/IMG_0042.MOV',
      locationId,
      name: 'IMG_0042.MOV',
      ext: '.mov',
      kind: 'video',
    });

    const linked = await linkLivePhotosForLocation(locationId, index, acceptBasenameSimilarity);
    assert.equal(linked, 1);

    const still = index.get('still-base');
    const video = index.get('video-base');
    assert.equal(still?.isLivePhoto, true);
    assert.equal(still?.livePhotoCompanionId, 'video-base');
    assert.equal(video?.livePhotoRole, 'companion');
    assert.equal(video?.livePhotoCompanionId, 'still-base');
  });

  it('does not pair by basename when visual similarity check fails', async () => {
    const index = makeMemoryIndex();
    const locationId = 'loc-visual-reject';

    upsert(index, {
      id: 'still-base',
      path: 'D:/photos/roll/IMG_0042.HEIC',
      locationId,
      name: 'IMG_0042.HEIC',
      ext: '.heic',
      kind: 'photo',
    });
    upsert(index, {
      id: 'video-base',
      path: 'D:/photos/roll/IMG_0042.MOV',
      locationId,
      name: 'IMG_0042.MOV',
      ext: '.mov',
      kind: 'video',
    });

    const linked = await linkLivePhotosForLocation(locationId, index, {
      verifyBasenameSimilarity: async () => false,
    });
    assert.equal(linked, 0);
    assert.equal(index.get('still-base')?.livePhotoRole, undefined);
    assert.equal(index.get('video-base')?.livePhotoRole, undefined);
  });

  it('pairs basename candidates only when visual similarity passes', async () => {
    const index = makeMemoryIndex();
    const locationId = 'loc-visual-pick';

    upsert(index, {
      id: 'jpeg-still',
      path: 'D:/photos/2025/005.JPEG',
      locationId,
      name: '005.JPEG',
      ext: '.jpeg',
      kind: 'photo',
    });
    upsert(index, {
      id: 'heic-still',
      path: 'D:/photos/2025/005.HEIC',
      locationId,
      name: '005.HEIC',
      ext: '.heic',
      kind: 'photo',
    });
    upsert(index, {
      id: 'video-base',
      path: 'D:/photos/2025/005.MOV',
      locationId,
      name: '005.MOV',
      ext: '.mov',
      kind: 'video',
    });

    const linked = await linkLivePhotosForLocation(locationId, index, {
      verifyBasenameSimilarity: async (still) => still.id === 'heic-still',
    });
    assert.equal(linked, 1);

    const heic = index.get('heic-still');
    const jpeg = index.get('jpeg-still');
    const video = index.get('video-base');

    assert.equal(heic?.isLivePhoto, true);
    assert.equal(heic?.livePhotoCompanionId, 'video-base');
    assert.equal(jpeg?.isLivePhoto, undefined);
    assert.equal(video?.livePhotoRole, 'companion');
  });

  it('pairs one MOV with the preferred still when multiple formats share a basename', async () => {
    const index = makeMemoryIndex();
    const locationId = 'loc-multi';

    upsert(index, {
      id: 'jpeg-still',
      path: 'D:/photos/2025/005.JPEG',
      locationId,
      name: '005.JPEG',
      ext: '.jpeg',
      kind: 'photo',
    });
    upsert(index, {
      id: 'heic-still',
      path: 'D:/photos/2025/005.HEIC',
      locationId,
      name: '005.HEIC',
      ext: '.heic',
      kind: 'photo',
    });
    upsert(index, {
      id: 'jpg-still',
      path: 'D:/photos/2025/005.JPG',
      locationId,
      name: '005.JPG',
      ext: '.jpg',
      kind: 'photo',
    });
    upsert(index, {
      id: 'video-base',
      path: 'D:/photos/2025/005.MOV',
      locationId,
      name: '005.MOV',
      ext: '.mov',
      kind: 'video',
    });

    const linked = await linkLivePhotosForLocation(locationId, index, acceptBasenameSimilarity);
    assert.equal(linked, 1);

    const heic = index.get('heic-still');
    const jpeg = index.get('jpeg-still');
    const jpg = index.get('jpg-still');
    const video = index.get('video-base');

    assert.equal(heic?.isLivePhoto, true);
    assert.equal(heic?.livePhotoCompanionId, 'video-base');
    assert.equal(jpeg?.isLivePhoto, undefined);
    assert.equal(jpg?.isLivePhoto, undefined);
    assert.equal(video?.livePhotoRole, 'companion');
  });

  it('reuses cached content ids when relinking a location', async () => {
    const index = makeMemoryIndex();
    const locationId = 'loc-cached';
    const contentId = 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE';

    upsert(index, {
      id: 'still-cached',
      path: 'D:/photos/roll/IMG_100.HEIC',
      locationId,
      name: 'IMG_100.HEIC',
      ext: '.heic',
      kind: 'photo',
      livePhotoContentId: contentId,
    });
    upsert(index, {
      id: 'video-cached',
      path: 'D:/photos/roll/IMG_100.MOV',
      locationId,
      name: 'IMG_100.MOV',
      ext: '.mov',
      kind: 'video',
      livePhotoContentId: contentId,
    });

    const linked = await linkLivePhotosForLocation(locationId, index);
    assert.equal(linked, 1);
    assert.equal(index.get('still-cached')?.livePhotoCompanionId, 'video-cached');
    assert.equal(index.get('video-cached')?.livePhotoRole, 'companion');
  });

  it('clears stale companion role when pair is broken', async () => {
    const index = makeMemoryIndex();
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

  it('pairs still and video when content id is embedded in HEIC binary but not readable via EXIF', async () => {
    const index = makeMemoryIndex();
    const locationId = 'loc-binary';
    const contentId = '6F998CEE-0A03-4883-A48A-A99482860F7A';
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-live-photo-'));
    const stillPath = path.join(tmpDir, '118.HEIC');
    const videoPath = path.join(tmpDir, '117.MOV');
    fs.writeFileSync(stillPath, Buffer.concat([
      Buffer.from('ftypheic'),
      Buffer.from(contentId, 'ascii'),
    ]));
    fs.writeFileSync(videoPath, Buffer.from('fake mov'));

    upsert(index, {
      id: 'still-binary',
      path: stillPath,
      locationId,
      name: '118.HEIC',
      ext: '.heic',
      kind: 'photo',
      mtimeMs: 1_700_000_000_002,
    });
    upsert(index, {
      id: 'video-binary',
      path: videoPath,
      locationId,
      name: '117.MOV',
      ext: '.mov',
      kind: 'video',
      livePhotoContentId: contentId,
      mtimeMs: 1_700_000_000_001,
    });

    const linked = await linkLivePhotosForLocation(locationId, index);
    assert.equal(linked, 1);

    const still = index.get('still-binary');
    const video = index.get('video-binary');
    assert.equal(still?.isLivePhoto, true);
    assert.equal(still?.livePhotoCompanionId, 'video-binary');
    assert.equal(still?.livePhotoContentId, contentId);
    assert.equal(video?.livePhotoRole, 'companion');
    assert.equal(video?.livePhotoCompanionId, 'still-binary');

    fs.rmSync(tmpDir, { recursive: true, force: true });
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
