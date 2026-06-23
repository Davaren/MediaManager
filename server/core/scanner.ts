import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { ManagedLocation, ScanProgress } from '../../src/shared/types';
import {
  AUDIO_EXTENSIONS,
  IMAGE_EXTENSIONS,
  mediaKind,
  VIDEO_EXTENSIONS,
} from '../../src/shared/mediaKind';
import { photoTimestampsFromStat } from '../../src/shared/photoDate';
import { normalizePathForCompare } from './pathNormalize';
import { getMetadataStore } from './metadata';
import { resolveRefreshScanDateTakenMs, resolveScanDateTakenMs } from './scanDate';
import { finishLocationScanWithLivePhotoLink } from './livePhotoLink';
import type { PhotoIndex } from './store';
import {
  flushScannedPhotosToLibrary,
  type PendingCatalogSync,
} from './library/backupCatalogSync';
import { useSqliteCatalog } from './library/storePlan';
import { resolvePathDateTakenMs } from './scanDate';
import { readScanDimensions } from './scanDimensions';
import { deleteThumbnail } from './thumbnails';
import { deleteHeicCache } from './heic';
import { deleteMotionCache } from './motionPhotoExtract';
import { yieldEventLoop, yieldIfBusy } from './asyncUtils';

export { IMAGE_EXTENSIONS, VIDEO_EXTENSIONS, AUDIO_EXTENSIONS, mediaKind };

function isMediaFile(name: string): boolean {
  const ext = path.extname(name).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext) || VIDEO_EXTENSIONS.has(ext) || AUDIO_EXTENSIONS.has(ext);
}

export function photoId(filePath: string): string {
  return crypto.createHash('sha1').update(normalizePathForCompare(filePath)).digest('hex');
}

export interface ScanLocationOptions {
  skipPrefixes?: string[];
  shouldCancel?: () => boolean;
}

export function finishCancelledScan(
  location: ManagedLocation,
  index: PhotoIndex,
  onProgress: (p: ScanProgress) => void,
  stats: { found: number; processed: number; currentFolder?: string },
): void {
  index.flush();
  onProgress({
    locationId: location.id,
    phase: 'cancelled',
    found: stats.found,
    processed: stats.processed,
    currentFolder: stats.currentFolder,
  });
}

/** Report often enough for scan progress without flooding events. */
export function shouldReportScanProgress(processed: number): boolean {
  return processed === 1 || processed % 25 === 0;
}

/** Yield to the event loop periodically during large scans. */
export const SCAN_YIELD_EVERY = 25;
export const SCAN_YIELD_INTERVAL_MS = 24;

/** Cooperative yield helper for long-running scan loops. */
export function createScanYielder() {
  let lastYieldMs = Date.now();
  return async (processed?: number): Promise<void> => {
    if (processed !== undefined && processed % SCAN_YIELD_EVERY === 0) {
      lastYieldMs = Date.now();
      await yieldEventLoop();
      return;
    }
    lastYieldMs = await yieldIfBusy(lastYieldMs, SCAN_YIELD_INTERVAL_MS);
  };
}

/** Display folder for paths inside a phone backup (relative archive paths). */
export function formatBackupScanFolder(relativePath: string): string {
  const dir = path.dirname(relativePath);
  return dir === '.' ? 'backup root' : dir;
}

/** Display path for the folder currently being scanned. */
export function formatScanFolder(locationRoot: string, folderPath: string): string {
  const root = path.resolve(locationRoot);
  const folder = path.resolve(folderPath);
  const rel = path.relative(root, folder);
  if (!rel || rel === '.') return path.basename(root) || root;
  return rel;
}

function isUnderSkipPrefix(dir: string, skipPrefixes: string[]): boolean {
  const normalized = normalizePathForCompare(path.resolve(dir));
  for (const prefix of skipPrefixes) {
    const p = normalizePathForCompare(path.resolve(prefix));
    if (normalized === p || normalized.startsWith(p + path.sep)) {
      return true;
    }
  }
  return false;
}

async function* walk(
  dir: string,
  skipPrefixes: string[],
): AsyncGenerator<{ type: 'enter'; dir: string } | { type: 'file'; path: string }> {
  if (isUnderSkipPrefix(dir, skipPrefixes)) return;

  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return; // unreadable directory, skip
  }
  const subdirs: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!isUnderSkipPrefix(full, skipPrefixes)) {
        subdirs.push(full);
      }
    } else if (entry.isFile() && isMediaFile(entry.name)) {
      yield { type: 'file', path: full };
    }
  }

  for (const subdir of subdirs) {
    yield { type: 'enter', dir: subdir };
    yield* walk(subdir, skipPrefixes);
  }
}

export async function scanLocation(
  location: ManagedLocation,
  index: PhotoIndex,
  onProgress: (p: ScanProgress) => void,
  options: ScanLocationOptions = {},
): Promise<void> {
  const skipPrefixes = options.skipPrefixes ?? [];
  const seen = new Set<string>();
  let found = 0;
  let processed = 0;
  let currentFolder = location.path;
  let lastFolderReportMs = 0;
  const maybeYield = createScanYielder();
  const pendingCatalog: PendingCatalogSync[] = [];
  const useCatalog = useSqliteCatalog();
  const metadataStore = getMetadataStore();

  const emitProgress = () => {
    onProgress({
      locationId: location.id,
      phase: 'indexing',
      found,
      processed,
      currentFolder: formatScanFolder(location.path, currentFolder),
    });
  };

  for await (const item of walk(location.path, skipPrefixes)) {
    if (options.shouldCancel?.()) {
      finishCancelledScan(location, index, onProgress, {
        found,
        processed,
        currentFolder: formatScanFolder(location.path, currentFolder),
      });
      return;
    }

    if (item.type === 'enter') {
      currentFolder = item.dir;
      const now = Date.now();
      if (now - lastFolderReportMs >= 200) {
        lastFolderReportMs = now;
        emitProgress();
      }
      await maybeYield();
      continue;
    }

    const filePath = item.path;
    found++;
    currentFolder = path.dirname(filePath);
    const id = photoId(filePath);
    seen.add(id);

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      continue;
    }

    const timestamps = photoTimestampsFromStat(stat);
    const ext = path.extname(filePath).toLowerCase();

    const existing = index.get(id);
    if (existing && existing.size === stat.size && existing.mtimeMs === stat.mtimeMs) {
      const refresh = resolveRefreshScanDateTakenMs(
        filePath,
        location.path,
        timestamps,
        metadataStore.get(id),
      );
      if (refresh) {
        metadataStore.applyScanDateTaken(id, refresh.dateMs, { authoritative: true });
      }
      processed++;
      if (shouldReportScanProgress(processed)) {
        emitProgress();
      }
      await maybeYield(processed);
      continue; // unchanged, keep cached hashes
    }

    const { dateMs, authoritative, embedded } = await resolveScanDateTakenMs(
      filePath,
      location.path,
      timestamps,
      ext,
    );
    if (authoritative) {
      metadataStore.applyScanDateTaken(id, dateMs, { authoritative: true });
    }

    const kind = mediaKind(ext);
    let width = embedded.width;
    let height = embedded.height;
    if ((!width || !height) && kind === 'photo') {
      const dims = await readScanDimensions(filePath, ext, kind);
      width = dims.width ?? width;
      height = dims.height ?? height;
    }

    const nextRecord = {
      id,
      path: filePath,
      locationId: location.id,
      name: path.basename(filePath),
      ext,
      kind,
      size: stat.size,
      ...timestamps,
      ...(width && height ? { width, height } : {}),
    };

    if (existing) {
      index.hashStore.clearHashesForPhoto(id);
      deleteThumbnail(id);
      deleteHeicCache(id);
      deleteMotionCache(id);
    }

    // When the catalog is on we defer the (expensive) catalog row + FTS rebuild to the
    // batched post-scan flush below, so skip the inline sync to avoid doing it twice per file.
    index.upsert(nextRecord, false, ['pixels'], {
      skipCatalogSync: useCatalog,
      deferHashMetaSync: true,
    });

    if (!authoritative) {
      metadataStore.ensureDefaultDateTaken(id, timestamps);
    }

    if (useCatalog) {
      const record = index.get(id);
      if (record) {
        const hasEmbeddedHints =
          embedded.exifDateMs !== undefined || embedded.exifGps !== undefined;
        pendingCatalog.push({
          record,
          options: {
            seedEmbedded: !hasEmbeddedHints,
            dateHints: {
              pathDateMs: resolvePathDateTakenMs(filePath, location.path, stat.mtimeMs),
              exifDateMs: embedded.exifDateMs,
            },
            gpsHints: embedded.exifGps ? { exifGps: embedded.exifGps } : undefined,
          },
        });
      }
    }

    processed++;

    if (shouldReportScanProgress(processed)) {
      emitProgress();
    }
    await maybeYield(processed);
  }

  // Drop records for files that disappeared from this location.
  const toRemove: string[] = [];
  index.forEachByLocation(location.id, (photo) => {
    if (!seen.has(photo.id)) toRemove.push(photo.id);
  });
  for (const id of toRemove) index.remove(id);

  if (pendingCatalog.length > 0) {
    await flushScannedPhotosToLibrary(pendingCatalog);
  }

  index.flushPendingHashMetaSync?.();

  await finishLocationScanWithLivePhotoLink(
    location,
    index,
    onProgress,
    {
      found,
      processed,
      currentFolder: formatScanFolder(location.path, location.path),
    },
    options,
  );
}
