import {
  getLibraryDb,
  flushLibraryDb,
  isCatalogMigrationComplete,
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

let migrating = false;
let catalogReadyResolve: (() => void) | null = null;
let catalogReadyPromise: Promise<void> = Promise.resolve();

/**
 * Resolves once the one-time JSON->SQLite catalog migration has finished, or
 * immediately when no migration is required. Catalog-dependent startup work
 * (maintenance, backfills, backup auto-unlock) should await this.
 */
export function whenCatalogReady(): Promise<void> {
  return catalogReadyPromise;
}

/** True while the first-run catalog migration is running in the background. */
export function isCatalogMigrating(): boolean {
  return migrating;
}

export function initLibraryStore(): void {
  if (initializing || initialized) return;
  if (!useSqliteLibrary() && !useSqliteCatalog()) return;
  initializing = true;
  try {
    getLibraryDb();
    scheduleLibraryDbMaintenance();

    // Captured before migration runs: drives whether the embedded-metadata
    // backfill is needed (migration flips isLibraryMigrationComplete()).
    const needsEmbeddedBackfill = !isLibraryMigrationComplete();
    const needsCatalogMigration =
      !bypassStartupCatalogMigration() && !isCatalogMigrationComplete();

    if (needsCatalogMigration) {
      // Run the (potentially slow) JSON->SQLite migration off the startup
      // critical path so the app shell becomes interactive immediately.
      migrating = true;
      catalogReadyPromise = new Promise<void>((resolve) => {
        catalogReadyResolve = resolve;
      });
      setImmediate(() => {
        try {
          migrateCatalogFromJsonIfNeeded();
        } catch (err) {
          console.error('[PhotoManager] Catalog migration failed:', err);
        } finally {
          migrating = false;
          catalogReadyResolve?.();
          catalogReadyResolve = null;
        }
      });
    }

    if (!bypassStartupMetadata()) {
      // Backfills read the migrated catalog, so they wait for migration to finish.
      void catalogReadyPromise.then(() => {
        setImmediate(() => {
          void (async () => {
            try {
              // Run metadata backfills sequentially — parallel EXIF/GPS/search writes
              // interleaved with WAL checkpoints caused photos index corruption.
              if (needsEmbeddedBackfill) await backfillEmbeddedMetadataIfNeeded();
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
      });
    }
    initialized = true;
  } finally {
    initializing = false;
  }
}

export function resetLibraryInitForTests(): void {
  initialized = false;
  migrating = false;
  catalogReadyResolve = null;
  catalogReadyPromise = Promise.resolve();
}
