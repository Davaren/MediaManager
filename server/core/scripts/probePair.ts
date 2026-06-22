import * as path from 'path';
import { readLivePhotoSignals } from '../livePhotoMetadata';
import { linkLivePhotosForLocation } from '../livePhotoLink';
import { photoId } from '../scanner';
import type { PhotoRecord } from '../../../src/shared/types';
import type { PhotoIndex } from '../store';

const dir = process.argv[2] ?? 'D:/Pictures/2026-06-21';
const names = process.argv.slice(3).length ? process.argv.slice(3) : ['118.HEIC', '122.MOV'];

async function main(): Promise<void> {
  for (const name of names) {
    const filePath = path.join(dir, name);
    const ext = path.extname(name).toLowerCase();
    const kind = ext === '.mov' ? 'video' : 'photo';
    const signals = await readLivePhotoSignals(filePath, kind, ext);
    console.log(name, signals);
  }

  const records: PhotoRecord[] = names.map((name) => {
    const filePath = path.join(dir, name);
    const ext = path.extname(name).toLowerCase();
    return {
      id: photoId(filePath),
      path: filePath,
      locationId: 'loc',
      name,
      ext,
      kind: ext === '.mov' ? 'video' : 'photo',
      size: 1,
      mtimeMs: 1,
    };
  });

  const map = new Map(records.map((r) => [r.id, r]));
  const index: PhotoIndex = {
    get: (id) => map.get(id),
    upsert: (r) => map.set(r.id, { ...r }),
    forEachByLocation: (loc, fn) => {
      for (const r of map.values()) if (r.locationId === loc) fn({ ...r });
    },
  } as PhotoIndex;

  const linked = await linkLivePhotosForLocation('loc', index, {
    resolvePath: async (r) => r.path,
  });
  console.log('linked', linked);
  for (const name of names) {
    const r = index.get(photoId(path.join(dir, name)));
    console.log(name, {
      isLivePhoto: r?.isLivePhoto,
      role: r?.livePhotoRole,
      companion: r?.livePhotoCompanionId,
      contentId: r?.livePhotoContentId,
    });
  }
}

void main();
