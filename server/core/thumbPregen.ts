import type { ManagedLocation, PhotoRecord } from '../../src/shared/types';
import { bootMark } from '../../src/shared/bootLog';
import {
  getResourceSnapshot,
  loadPressureScale,
  memoryPressureScale,
} from './ai/hardwareProfile';
import { resolvePhotoDiskPath } from './backups/resolve';
import { yieldEventLoop, yieldIfBusy } from './asyncUtils';
import { renderPath } from './edits';
import { thumbPregenSemaphore } from './semaphore';
import type { PhotoIndex, PhotoIndexSqlite, SettingsStore } from './store';
import { getThumbnail, hasValidThumbnail } from './thumbnails';

export interface ThumbPregenDeps {
  index: PhotoIndex;
  settings: SettingsStore;
}

const BATCH_SIZE = 32;
const YIELD_EVERY_MS = 48;
const THROTTLE_SLEEP_MS = 750;

let jobChain: Promise<void> = Promise.resolve();

function shouldThrottlePregen(): boolean {
  const snap = getResourceSnapshot();
  const scale = Math.min(
    memoryPressureScale(snap.freeRamGb, snap.totalRamGb),
    loadPressureScale(snap.loadAvg1, snap.cpuCount),
  );
  return scale < 0.5;
}

function* iterPhotoBatches(index: PhotoIndex, batchSize: number): Generator<PhotoRecord[]> {
  const sqlite = index as PhotoIndexSqlite;
  if (typeof sqlite.iterPhotoRecords === 'function') {
    yield* sqlite.iterPhotoRecords(batchSize, { orderBy: 'mtime-desc' });
    return;
  }
  const all = index.all();
  for (let i = 0; i < all.length; i += batchSize) {
    yield all.slice(i, i + batchSize);
  }
}

async function waitForResources(): Promise<void> {
  while (shouldThrottlePregen()) {
    await yieldEventLoop();
    await new Promise<void>((resolve) => setTimeout(resolve, THROTTLE_SLEEP_MS));
  }
}

async function pregenPhoto(
  photo: PhotoRecord,
  location: ManagedLocation | undefined,
  index: PhotoIndex,
): Promise<'generated' | 'skipped'> {
  if (renderPath(photo.id, photo.locationId)) return 'skipped';

  const diskPath = await resolvePhotoDiskPath(photo, location);
  if (hasValidThumbnail(photo.id, diskPath, undefined, photo.locationId)) return 'skipped';

  const thumb = await thumbPregenSemaphore.acquire(() =>
    getThumbnail(photo.id, diskPath, photo.kind, undefined, photo.ext, photo.locationId),
  );
  if (thumb.durationMs !== undefined && photo.durationMs === undefined) {
    index.upsert({ ...photo, durationMs: thumb.durationMs });
  }
  return 'generated';
}

async function runLocationPregen(deps: ThumbPregenDeps, locationId: string): Promise<void> {
  const location = deps.settings.getLocation(locationId);
  const photos: PhotoRecord[] = [];
  deps.index.forEachByLocation(locationId, (photo) => photos.push(photo));
  if (photos.length === 0) return;

  let generated = 0;
  let skipped = 0;
  let lastYield = Date.now();

  for (const photo of photos) {
    await waitForResources();
    try {
      const result = await pregenPhoto(photo, location, deps.index);
      if (result === 'generated') generated++;
      else skipped++;
    } catch {
      /* unreadable or unsupported */
    }
    lastYield = await yieldIfBusy(lastYield, YIELD_EVERY_MS);
  }

  if (generated > 0) {
    console.info(
      `[PhotoManager] Thumbnail pregen for location ${locationId}: ${generated} generated, ${skipped} skipped`,
    );
  }
}

async function runStartupPregen(deps: ThumbPregenDeps): Promise<void> {
  bootMark('maintenance:thumb-pregen:start');
  let generated = 0;
  let skipped = 0;
  let lastYield = Date.now();

  for (const batch of iterPhotoBatches(deps.index, BATCH_SIZE)) {
    await waitForResources();
    for (const photo of batch) {
      const location = deps.settings.getLocation(photo.locationId);
      try {
        const result = await pregenPhoto(photo, location, deps.index);
        if (result === 'generated') generated++;
        else skipped++;
      } catch {
        /* unreadable or unsupported */
      }
      lastYield = await yieldIfBusy(lastYield, YIELD_EVERY_MS);
    }
    await yieldEventLoop();
  }

  bootMark(`maintenance:thumb-pregen:done generated=${generated} skipped=${skipped}`);
  if (generated > 0) {
    console.info(
      `[PhotoManager] Startup thumbnail pregen: ${generated} generated, ${skipped} already cached`,
    );
  }
}

function enqueueJob(label: string, fn: () => Promise<void>): void {
  jobChain = jobChain
    .then(fn)
    .catch((err) => console.warn(`[PhotoManager] Thumb pregen (${label}) failed:`, err));
}

/** Queue a low-priority pass over the whole library (runs once per app session). */
export function scheduleThumbPregenStartup(deps: ThumbPregenDeps): void {
  enqueueJob('startup', () => runStartupPregen(deps));
}

/** Queue thumbnail generation for photos in a location (e.g. after scan). */
export function scheduleThumbPregenForLocation(deps: ThumbPregenDeps, locationId: string): void {
  enqueueJob(`location:${locationId}`, () => runLocationPregen(deps, locationId));
}

/** Test hook — wait until queued pregen jobs finish. */
export function flushThumbPregenForTests(): Promise<void> {
  return jobChain;
}
