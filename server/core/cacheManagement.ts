import * as fs from 'fs';
import * as path from 'path';
import type {
  CacheCategory,
  CacheCategoryStats,
  CacheGroupStats,
  CacheGroupTarget,
  CacheStats,
  ClearCacheResult,
  ManagedLocation,
} from '../../src/shared/types';
import { deleteFaceCrop } from './ai/faceCrop';
import { getFacesStore } from './ai/facesStore';
import { deleteHeicCache, heicCachePath } from './heic';
import { deleteMotionCache, motionCachePath } from './motionPhotoExtract';
import { getUserDataDir, modelsDir } from './paths';
import { invalidateQuerySnapshots, getQuerySnapshotCacheSize } from './querySnapshot';
import type { PhotoIndex } from './store';
import { deleteThumbnail, thumbnailPath } from './thumbnails';

const ORPHANED_GROUP_ID = '__orphaned__';

interface DirStats {
  fileCount: number;
  bytes: number;
}

export interface CacheStatsDeps {
  locations: ManagedLocation[];
  index: PhotoIndex;
}

async function dirStats(dir: string): Promise<DirStats> {
  let fileCount = 0;
  let bytes = 0;
  try {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const sub = await dirStats(full);
        fileCount += sub.fileCount;
        bytes += sub.bytes;
      } else if (entry.isFile()) {
        fileCount += 1;
        bytes += (await fs.promises.stat(full)).size;
      }
    }
  } catch {
    // missing or unreadable
  }
  return { fileCount, bytes };
}

async function clearDir(dir: string): Promise<DirStats> {
  const before = await dirStats(dir);
  try {
    await fs.promises.rm(dir, { recursive: true, force: true });
    await fs.promises.mkdir(dir, { recursive: true });
  } catch {
    // ignore
  }
  return before;
}

const CATEGORY_DIRS: Record<Exclude<CacheCategory, 'memory'>, () => string> = {
  thumbnails: () => path.join(getUserDataDir(), 'thumbs'),
  heic: () => path.join(getUserDataDir(), 'heic-cache'),
  motion: () => path.join(getUserDataDir(), 'motion-cache'),
  faceCrops: () => path.join(getUserDataDir(), 'face-crops'),
  backupCache: () => path.join(getUserDataDir(), 'backup-cache'),
  models: () => modelsDir(),
};

const CATEGORY_META: Record<
  CacheCategory,
  { label: string; description: string; destructive?: boolean }
> = {
  thumbnails: {
    label: 'Thumbnails',
    description: 'Generated preview images. Rebuilt automatically when you browse the library.',
  },
  heic: {
    label: 'HEIC / TIFF conversions',
    description: 'JPEG copies of HEIC/HEIF and TIFF files used for display and analysis.',
  },
  motion: {
    label: 'Motion photo extracts',
    description: 'Extracted MP4 clips from Android motion photos for playback in the viewer.',
  },
  faceCrops: {
    label: 'Face crops',
    description: 'Small face thumbnails shown in People and review views.',
  },
  backupCache: {
    label: 'Phone backup cache',
    description: 'Extracted databases and decrypted files from phone backups.',
  },
  models: {
    label: 'Downloaded AI models',
    description: 'Enhanced face models and CLIP weights. Essential models stay bundled with the app.',
    destructive: true,
  },
  memory: {
    label: 'In-memory query cache',
    description: 'Cached library query results and AI review data held in server memory.',
  },
};

const MODEL_GROUP_LABELS: Record<string, string> = {
  auraface: 'AuraFace (enhanced face detection)',
};

function locationLabel(loc: ManagedLocation): string {
  const device = loc.backupMeta?.deviceName?.trim();
  if (device) return device;
  const custom = loc.label?.trim();
  if (custom) return custom;
  return path.basename(loc.path) || loc.id;
}

function modelGroupLabel(dirName: string): string {
  return MODEL_GROUP_LABELS[dirName] ?? dirName.replace(/-/g, ' ');
}

function emptyGroupMap(): Map<string, DirStats> {
  return new Map();
}

function addToGroup(map: Map<string, DirStats>, groupId: string, fileCount: number, bytes: number): void {
  const existing = map.get(groupId) ?? { fileCount: 0, bytes: 0 };
  existing.fileCount += fileCount;
  existing.bytes += bytes;
  map.set(groupId, existing);
}

function groupsFromMap(
  map: Map<string, DirStats>,
  labelFor: (groupId: string) => string,
): CacheGroupStats[] {
  const groups: CacheGroupStats[] = [];
  for (const [id, stats] of map) {
    if (stats.fileCount === 0 && stats.bytes === 0) continue;
    groups.push({
      id,
      label: labelFor(id),
      fileCount: stats.fileCount,
      bytes: stats.bytes,
    });
  }
  groups.sort((a, b) => {
    if (a.id === ORPHANED_GROUP_ID) return 1;
    if (b.id === ORPHANED_GROUP_ID) return -1;
    return a.label.localeCompare(b.label, undefined, { sensitivity: 'base' });
  });
  return groups;
}

function photoLocationId(index: PhotoIndex, photoId: string): string | undefined {
  return index.get(photoId)?.locationId;
}

function faceLocationId(index: PhotoIndex, faceId: string): string | undefined {
  const face = getFacesStore().get(faceId);
  if (!face) return undefined;
  return photoLocationId(index, face.photoId);
}

async function groupFlatPhotoCache(
  dir: string,
  idFromName: (name: string) => string | null,
  resolveLocationId: (id: string) => string | undefined,
  locations: ManagedLocation[],
): Promise<CacheGroupStats[]> {
  const map = emptyGroupMap();
  const locationLabels = new Map(locations.map((loc) => [loc.id, locationLabel(loc)]));

  try {
    const names = await fs.promises.readdir(dir);
    for (const name of names) {
      const full = path.join(dir, name);
      let stat: fs.Stats;
      try {
        stat = await fs.promises.stat(full);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;

      const id = idFromName(name);
      if (!id) continue;

      const locationId = resolveLocationId(id);
      const groupId = locationId && locationLabels.has(locationId) ? locationId : ORPHANED_GROUP_ID;
      addToGroup(map, groupId, 1, stat.size);
    }
  } catch {
    // missing dir
  }

  return groupsFromMap(map, (groupId) =>
    groupId === ORPHANED_GROUP_ID ? 'Other / orphaned' : (locationLabels.get(groupId) ?? groupId),
  );
}

async function groupBackupCache(dir: string, locations: ManagedLocation[]): Promise<CacheGroupStats[]> {
  const map = emptyGroupMap();
  const locationLabels = new Map(locations.map((loc) => [loc.id, locationLabel(loc)]));

  try {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const sub = await dirStats(path.join(dir, entry.name));
      addToGroup(map, entry.name, sub.fileCount, sub.bytes);
    }
  } catch {
    // missing dir
  }

  return groupsFromMap(map, (groupId) =>
    groupId === ORPHANED_GROUP_ID
      ? 'Other / orphaned'
      : (locationLabels.get(groupId) ?? `Backup ${groupId.slice(0, 8)}…`),
  );
}

async function groupModelsCache(dir: string): Promise<CacheGroupStats[]> {
  const map = emptyGroupMap();

  try {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const sub = await dirStats(full);
        addToGroup(map, entry.name, sub.fileCount, sub.bytes);
      } else if (entry.isFile()) {
        const stat = await fs.promises.stat(full);
        addToGroup(map, '__root__', 1, stat.size);
      }
    }
  } catch {
    // missing dir
  }

  return groupsFromMap(map, (groupId) =>
    groupId === '__root__' ? 'Other model files' : modelGroupLabel(groupId),
  );
}

async function buildCategoryGroups(
  id: Exclude<CacheCategory, 'memory'>,
  deps: CacheStatsDeps,
): Promise<CacheGroupStats[] | undefined> {
  const dir = CATEGORY_DIRS[id]();

  switch (id) {
    case 'thumbnails':
      return groupFlatPhotoCache(
        dir,
        (name) => (name.endsWith('.webp') ? name.slice(0, -5) : null),
        (photoId) => photoLocationId(deps.index, photoId),
        deps.locations,
      );
    case 'heic':
      return groupFlatPhotoCache(
        dir,
        (name) => (name.endsWith('.jpg') ? name.slice(0, -4) : null),
        (photoId) => photoLocationId(deps.index, photoId),
        deps.locations,
      );
    case 'motion':
      return groupFlatPhotoCache(
        dir,
        (name) => (name.endsWith('.mp4') ? name.slice(0, -4) : null),
        (photoId) => photoLocationId(deps.index, photoId),
        deps.locations,
      );
    case 'faceCrops':
      return groupFlatPhotoCache(
        dir,
        (name) => (name.endsWith('.jpg') ? name.slice(0, -4) : null),
        (faceId) => faceLocationId(deps.index, faceId),
        deps.locations,
      );
    case 'backupCache':
      return groupBackupCache(dir, deps.locations);
    case 'models':
      return groupModelsCache(dir);
    default:
      return undefined;
  }
}

function fileSizeIfExists(filePath: string): number {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

function clearPhotoCacheForLocation(
  category: 'thumbnails' | 'heic' | 'motion',
  locationId: string,
  deps: CacheStatsDeps,
): number {
  let freed = 0;
  for (const photoId of deps.index.getIdsByLocation(locationId)) {
    const filePath =
      category === 'thumbnails'
        ? thumbnailPath(photoId)
        : category === 'heic'
          ? heicCachePath(photoId)
          : motionCachePath(photoId);
    freed += fileSizeIfExists(filePath);
    if (category === 'thumbnails') deleteThumbnail(photoId);
    else if (category === 'heic') deleteHeicCache(photoId);
    else deleteMotionCache(photoId);
  }
  return freed;
}

function clearFaceCropsForLocation(locationId: string, deps: CacheStatsDeps): number {
  let freed = 0;
  const facesStore = getFacesStore();
  for (const photoId of deps.index.getIdsByLocation(locationId)) {
    for (const face of facesStore.getByPhoto(photoId)) {
      const filePath = path.join(getUserDataDir(), 'face-crops', `${face.id}.jpg`);
      freed += fileSizeIfExists(filePath);
      deleteFaceCrop(face.id);
    }
  }
  return freed;
}

async function clearOrphanedFlatCache(
  category: 'thumbnails' | 'heic' | 'motion' | 'faceCrops',
  deps: CacheStatsDeps,
): Promise<number> {
  const dir = CATEGORY_DIRS[category === 'faceCrops' ? 'faceCrops' : category]();
  const idFromName =
    category === 'faceCrops'
      ? (name: string) => (name.endsWith('.jpg') ? name.slice(0, -4) : null)
      : category === 'heic'
        ? (name: string) => (name.endsWith('.jpg') ? name.slice(0, -4) : null)
        : category === 'motion'
          ? (name: string) => (name.endsWith('.mp4') ? name.slice(0, -4) : null)
          : (name: string) => (name.endsWith('.webp') ? name.slice(0, -5) : null);
  const resolveLocationId =
    category === 'faceCrops'
      ? (id: string) => faceLocationId(deps.index, id)
      : (id: string) => photoLocationId(deps.index, id);

  let freed = 0;
  try {
    const names = await fs.promises.readdir(dir);
    for (const name of names) {
      const full = path.join(dir, name);
      let stat: fs.Stats;
      try {
        stat = await fs.promises.stat(full);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;

      const id = idFromName(name);
      if (!id) continue;

      const locationId = resolveLocationId(id);
      const knownLocation = locationId && deps.locations.some((loc) => loc.id === locationId);
      if (knownLocation) continue;

      try {
        await fs.promises.unlink(full);
        freed += stat.size;
      } catch {
        // ignore
      }
    }
  } catch {
    // missing dir
  }
  return freed;
}

async function clearCacheGroup(
  target: CacheGroupTarget,
  deps: CacheStatsDeps,
): Promise<number> {
  const { category, groupId } = target;

  if (category === 'memory') return 0;

  if (groupId === ORPHANED_GROUP_ID || groupId === '__root__') {
    if (category === 'thumbnails' || category === 'heic' || category === 'motion' || category === 'faceCrops') {
      return clearOrphanedFlatCache(category, deps);
    }
    return 0;
  }

  switch (category) {
    case 'thumbnails':
    case 'heic':
    case 'motion':
      return clearPhotoCacheForLocation(category, groupId, deps);
    case 'faceCrops':
      return clearFaceCropsForLocation(groupId, deps);
    case 'backupCache': {
      const dir = path.join(CATEGORY_DIRS.backupCache(), groupId);
      const before = await dirStats(dir);
      try {
        await fs.promises.rm(dir, { recursive: true, force: true });
      } catch {
        // ignore
      }
      return before.bytes;
    }
    case 'models': {
      const dir = path.join(CATEGORY_DIRS.models(), groupId);
      const before = await dirStats(dir);
      try {
        await fs.promises.rm(dir, { recursive: true, force: true });
      } catch {
        // ignore
      }
      return before.bytes;
    }
    default:
      return 0;
  }
}

export async function getCacheStats(deps: CacheStatsDeps): Promise<CacheStats> {
  const categories: CacheCategoryStats[] = [];

  for (const [id, resolveDir] of Object.entries(CATEGORY_DIRS) as [
    Exclude<CacheCategory, 'memory'>,
    () => string,
  ][]) {
    const stats = await dirStats(resolveDir());
    const meta = CATEGORY_META[id];
    const groups = await buildCategoryGroups(id, deps);
    categories.push({
      id,
      label: meta.label,
      description: meta.description,
      fileCount: stats.fileCount,
      bytes: stats.bytes,
      destructive: meta.destructive,
      groups: groups && groups.length > 0 ? groups : undefined,
    });
  }

  const memoryMeta = CATEGORY_META.memory;
  categories.push({
    id: 'memory',
    label: memoryMeta.label,
    description: memoryMeta.description,
    fileCount: getQuerySnapshotCacheSize(),
    bytes: 0,
  });

  const totalBytes = categories.reduce((sum, c) => sum + c.bytes, 0);
  return { userDataDir: getUserDataDir(), categories, totalBytes };
}

export async function clearCacheCategories(
  categories: CacheCategory[] | undefined,
  groups: CacheGroupTarget[] | undefined,
  deps: CacheStatsDeps,
  invalidateAiCaches: () => void,
): Promise<ClearCacheResult> {
  const cleared: CacheCategory[] = [];
  const clearedGroups: CacheGroupTarget[] = [];
  let freedBytes = 0;

  for (const id of [...new Set(categories ?? [])]) {
    if (id === 'memory') {
      invalidateQuerySnapshots();
      invalidateAiCaches();
      cleared.push(id);
      continue;
    }

    const dir = CATEGORY_DIRS[id]();
    const before = await clearDir(dir);
    freedBytes += before.bytes;
    cleared.push(id);
  }

  for (const target of groups ?? []) {
    if (categories?.includes(target.category)) continue;
    freedBytes += await clearCacheGroup(target, deps);
    clearedGroups.push(target);
  }

  return { cleared, clearedGroups, freedBytes };
}
