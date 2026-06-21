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

let initialized = false;
let initializing = false;

export function initLibraryStore(): void {
  if (initializing || initialized) return;
  if (!useSqliteLibrary() && !useSqliteCatalog()) return;
  initializing = true;
  try {
    getLibraryDb();
    scheduleLibraryDbMaintenance();
    const needsMigration = !isLibraryMigrationComplete();
    if (!bypassStartupCatalogMigration()) {
      migrateCatalogFromJsonIfNeeded();
    }
    if (!bypassStartupMetadata()) {
      setImmediate(() => {
        void (async () => {
          try {
            // Run metadata backfills sequentially — parallel EXIF/GPS/search writes
            // interleaved with WAL checkpoints caused photos index corruption.
            if (needsMigration) await backfillEmbeddedMetadataIfNeeded();
            await backfillGpsMetadataIfNeeded();
            await scheduleBackfillPhotoSearchIndex();
            backfillNsfwTagsFromAnalysisFlags();
            backfillPhotoDenormalizedFields();
            flushLibraryDb();
          } catch (err) {
            console.warn('[PhotoManager] metadata backfill failed:', err);
          }
        })();
      });
    }
    initialized = true;
  } finally {
    initializing = false;
  }
}

export function resetLibraryInitForTests(): void {
  initialized = false;
}
