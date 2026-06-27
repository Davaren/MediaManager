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
import {
  libraryArtifactsRoot,
  locationArtifactsDir,
  rmIfExists,
  type ArtifactSubdir,
} from './artifacts/paths';
import { getUserDataDir, modelsDir } from './paths';
import { invalidateQuerySnapshots, getQuerySnapshotCacheSize } from './querySnapshot';
import type { PhotoIndex } from './store';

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

const ARTIFACT_CATEGORY_SUBDIR: Partial<Record<Exclude<CacheCategory, 'memory' | 'models'>, ArtifactSubdir>> = {
  thumbnails: 'thumbs',
  heic: 'heic',
  video: 'video',
  motion: 'motion',
  faceCrops: 'face-crops',
  backupCache: 'backup-cache',
};

const CATEGORY_DIRS: Record<'models' | 'backupCache', () => string> = {
  backupCache: () => libraryArtifactsRoot(),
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
  video: {
    label: 'Video conversions',
    description: 'MP4 copies of MOV and other formats transcoded for in-app playback.',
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

async function dirStatsArtifactCategory(subdir: ArtifactSubdir): Promise<DirStats> {
  const root = libraryArtifactsRoot();
  let fileCount = 0;
  let bytes = 0;
  try {
    const entries = await fs.promises.readdir(root, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const sub = await dirStats(path.join(root, entry.name, subdir));
      fileCount += sub.fileCount;
      bytes += sub.bytes;
    }
  } catch {}
  return { fileCount, bytes };
}

async function clearArtifactCategoryEverywhere(subdir: ArtifactSubdir): Promise<number> {
  const root = libraryArtifactsRoot();
  let freed = 0;
  try {
    const entries = await fs.promises.readdir(root, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(root, entry.name, subdir);
      const before = await dirStats(dir);
      try {
        await fs.promises.rm(dir, { recursive: true, force: true });
        await fs.promises.mkdir(dir, { recursive: true });
      } catch {}
      freed += before.bytes;
    }
  } catch {}
  return freed;
}

async function groupLocationArtifactCache(
  subdir: ArtifactSubdir,
  locations: ManagedLocation[],
): Promise<CacheGroupStats[]> {
  const map = emptyGroupMap();
  const locationLabels = new Map(locations.map((loc) => [loc.id, locationLabel(loc)]));
  const active = new Set(locations.map((loc) => loc.id));
  const root = libraryArtifactsRoot();
  try {
    const entries = await fs.promises.readdir(root, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const sub = await dirStats(path.join(root, entry.name, subdir));
      const groupId = active.has(entry.name) ? entry.name : ORPHANED_GROUP_ID;
      addToGroup(map, groupId, sub.fileCount, sub.bytes);
    }
  } catch {}
  return groupsFromMap(map, (groupId) => {
    const known = locationLabels.has(groupId);
    if (!known && groupId !== ORPHANED_GROUP_ID) {
      return `Other / orphaned (${groupId.slice(0, 8)}…)`;
    }
    return groupId === ORPHANED_GROUP_ID
      ? 'Other / orphaned'
      : (locationLabels.get(groupId) ?? groupId);
  });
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
  const subdir = ARTIFACT_CATEGORY_SUBDIR[id];
  if (subdir) {
    return groupLocationArtifactCache(subdir, deps.locations);
  }

  if (id === 'models') {
    return groupModelsCache(CATEGORY_DIRS.models());
  }
  return undefined;
}

function fileSizeIfExists(filePath: string): number {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

function clearPhotoCacheForLocation(
  category: 'thumbnails' | 'heic' | 'video' | 'motion',
  locationId: string,
): number {
  const subdir = ARTIFACT_CATEGORY_SUBDIR[category]!;
  const scopedDir = path.join(locationArtifactsDir(locationId), subdir);
  let freed = 0;
  try {
    for (const name of fs.readdirSync(scopedDir)) {
      freed += fileSizeIfExists(path.join(scopedDir, name));
    }
  } catch {}
  rmIfExists(scopedDir);
  fs.mkdirSync(scopedDir, { recursive: true });
  return freed;
}

function clearFaceCropsForLocation(locationId: string): number {
  const scopedDir = path.join(locationArtifactsDir(locationId), 'face-crops');
  let freed = 0;
  try {
    for (const name of fs.readdirSync(scopedDir)) {
      freed += fileSizeIfExists(path.join(scopedDir, name));
    }
  } catch {}
  rmIfExists(scopedDir);
  fs.mkdirSync(scopedDir, { recursive: true });
  return freed;
}

async function clearOrphanedArtifactLocations(deps: CacheStatsDeps): Promise<number> {
  const active = new Set(deps.locations.map((l) => l.id));
  const root = libraryArtifactsRoot();
  let freed = 0;
  try {
    const entries = await fs.promises.readdir(root, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || active.has(entry.name)) continue;
      const dir = path.join(root, entry.name);
      const before = await dirStats(dir);
      try {
        await fs.promises.rm(dir, { recursive: true, force: true });
      } catch {}
      freed += before.bytes;
    }
  } catch {}
  return freed;
}

async function clearCacheGroup(
  target: CacheGroupTarget,
  deps: CacheStatsDeps,
): Promise<number> {
  const { category, groupId } = target;

  if (category === 'memory') return 0;

  if (groupId === ORPHANED_GROUP_ID || groupId === '__root__') {
    if (
      category === 'thumbnails' ||
      category === 'heic' ||
      category === 'video' ||
      category === 'motion' ||
      category === 'faceCrops' ||
      category === 'backupCache'
    ) {
      return clearOrphanedArtifactLocations(deps);
    }
    return 0;
  }

  switch (category) {
    case 'thumbnails':
    case 'heic':
    case 'video':
    case 'motion':
      return clearPhotoCacheForLocation(category, groupId);
    case 'faceCrops':
      return clearFaceCropsForLocation(groupId);
    case 'backupCache': {
      const dir = path.join(locationArtifactsDir(groupId), 'backup-cache');
      const before = await dirStats(dir);
      try {
        await fs.promises.rm(dir, { recursive: true, force: true });
      } catch {}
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

  for (const id of [
    'thumbnails',
    'heic',
    'video',
    'motion',
    'faceCrops',
    'backupCache',
    'models',
  ] as const) {
    const subdir = ARTIFACT_CATEGORY_SUBDIR[id];
    const stats = subdir
      ? await dirStatsArtifactCategory(subdir)
      : await dirStats(CATEGORY_DIRS[id]());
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

    const subdir = ARTIFACT_CATEGORY_SUBDIR[id];
    if (subdir) {
      freedBytes += await clearArtifactCategoryEverywhere(subdir);
      cleared.push(id);
      continue;
    }

    const dir = CATEGORY_DIRS[id as 'models']();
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
