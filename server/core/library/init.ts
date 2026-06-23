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
import { bootMark, bootTimed, bootTimedSync } from '../../../src/shared/bootLog';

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
    bootMark('library:init-store:start');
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
        void bootTimed('library:catalog-migration', async () => {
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
      });
    } else if (bypassStartupCatalogMigration()) {
      bootMark('library:catalog-migration:skipped');
    }

    if (!bypassStartupMetadata()) {
      // Backfills read the migrated catalog, so they wait for migration to finish.
      void catalogReadyPromise.then(() => {
        setImmediate(() => {
          void bootTimed('metadata:backfill-all', async () => {
            try {
              // Run metadata backfills sequentially — parallel EXIF/GPS/search writes
              // interleaved with WAL checkpoints caused photos index corruption.
              if (needsEmbeddedBackfill) {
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
  migrating = false;
  catalogReadyResolve = null;
  catalogReadyPromise = Promise.resolve();
}
