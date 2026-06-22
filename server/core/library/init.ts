import {
  getCatalogMeta,
  getLibraryDb,
  flushLibraryDb,
  isLibraryMigrationComplete,
  scheduleLibraryDbMaintenance,
} from './libraryDb';
import { migrateCatalogFromJsonIfNeeded } from './migrateCatalog';
import { backfillEmbeddedMetadataIfNeeded } from './exifBackfill';
import { backfillGpsMetadataIfNeeded } from './gpsBackfill';
import {
  backfillNsfwTagsFromAnalysisFlags,
  backfillPhotoDenormalizedFields,
  scheduleBackfillPhotoSearchIndex,
} from './queryIndex';
import { useSqliteCatalog, useSqliteLibrary } from './storePlan';
import { bypassStartupCatalogMigration, bypassStartupMetadata } from '../../../src/shared/startupBypass';
import { bootMark, bootTimed, bootTimedSync } from '../../../src/shared/bootLog';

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
    const needsMigration = !isLibraryMigrationComplete();
    if (!bypassStartupCatalogMigration()) {
      migrateCatalogFromJsonIfNeeded();
    } else {
      bootMark('library:catalog-migration:skipped');
    }
    if (!bypassStartupMetadata()) {
      setImmediate(() => {
        void bootTimed('metadata:backfill-all', async () => {
          try {
            // Run metadata backfills sequentially — parallel EXIF/GPS/search writes
            // interleaved with WAL checkpoints caused photos index corruption.
            if (needsMigration) {
              await bootTimed('metadata:exif', () => backfillEmbeddedMetadataIfNeeded());
            }
            await bootTimed('metadata:gps', () => backfillGpsMetadataIfNeeded());
            await bootTimed('metadata:search-index', () => scheduleBackfillPhotoSearchIndex());
            bootTimedSync('metadata:nsfw', () => backfillNsfwTagsFromAnalysisFlags());
            bootTimedSync('metadata:denormalized', () => backfillPhotoDenormalizedFields());
            flushLibraryDb();
          } catch (err) {
            console.warn('[PhotoManager] metadata backfill failed:', err);
          }
        });
      });
    } else {
      bootMark('metadata:backfill-all:skipped');
    }
    bootMark('library:init-store:done');
    initialized = true;
  } finally {
    initializing = false;
  }
}

export function resetLibraryInitForTests(): void {
  initialized = false;
}
