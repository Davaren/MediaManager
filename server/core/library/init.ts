import {
  getLibraryDb,
  flushLibraryDb,
  scheduleLibraryDbMaintenance,
} from './libraryDb';
import { backfillEmbeddedMetadataIfNeeded } from './exifBackfill';
import { backfillGpsMetadataIfNeeded } from './gpsBackfill';
import { backfillEffectiveDatesIfNeeded } from './dateBackfill';
import {
  scheduleBackfillNsfwTagsFromAnalysisFlags,
  scheduleBackfillPhotoDenormalizedFields,
  scheduleBackfillPhotoSearchIndex,
} from './queryIndex';
import { useSqliteCatalog, useSqliteLibrary } from './storePlan';
import { bypassStartupMetadata } from '../../../src/shared/startupBypass';
import { bootMark, bootTimed } from '../../../src/shared/bootLog';
import { enqueueStartupJob, enqueueDeferredStartupJob } from '../context/startupJobQueue';

let initialized = false;
let initializing = false;

export function initLibraryStore(): void {
  if (initializing || initialized) return;
  if (!useSqliteLibrary() && !useSqliteCatalog()) return;
  initializing = true;
  try {
    bootMark('library:init-store:start');
    getLibraryDb();
    scheduleLibraryDbMaintenance();
    bootMark('library:init-store:done');
    initialized = true;
  } finally {
    initializing = false;
  }
}

/** Core metadata backfills (no EXIF — deferred until app is interactive). */
export function scheduleLibraryMetadataBackfill(): void {
  if (bypassStartupMetadata()) {
    bootMark('metadata:backfill-all:skipped');
    return;
  }

  enqueueStartupJob('metadata:backfill-core', async () => {
    await bootTimed('metadata:backfill-core', async () => {
      try {
        // Run metadata backfills sequentially — parallel EXIF/GPS/search writes
        // interleaved with WAL checkpoints caused photos index corruption.
        await bootTimed('metadata:date-earliest', () => backfillEffectiveDatesIfNeeded());
        await bootTimed('metadata:gps', () => backfillGpsMetadataIfNeeded());
        await bootTimed('metadata:search-index', () => scheduleBackfillPhotoSearchIndex());
        await bootTimed('metadata:nsfw', () => scheduleBackfillNsfwTagsFromAnalysisFlags());
        await bootTimed('metadata:denormalized', () => scheduleBackfillPhotoDenormalizedFields());
        flushLibraryDb();
      } catch (err) {
        console.warn('[PhotoManager] metadata backfill failed:', err);
      }
    });
  });

  enqueueDeferredStartupJob('metadata:exif', async () => {
    try {
      await bootTimed('metadata:exif', () => backfillEmbeddedMetadataIfNeeded());
      flushLibraryDb();
    } catch (err) {
      console.warn('[PhotoManager] EXIF metadata backfill failed:', err);
    }
  });
}

export function resetLibraryInitForTests(): void {
  initialized = false;
}
