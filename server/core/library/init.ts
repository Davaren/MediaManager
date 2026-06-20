import { getLibraryDb, isLibraryMigrationComplete } from './libraryDb';
import { migrateLibraryFromJsonIfNeeded } from './migrateFromJson';
import { backfillEmbeddedMetadataIfNeeded } from './exifBackfill';
import { backfillGpsMetadataIfNeeded } from './gpsBackfill';
import { backfillNsfwTagsFromAnalysisFlags, backfillPhotoDenormalizedFields } from './queryIndex';
import { useSqliteLibrary } from './storePlan';

let initialized = false;

export function initLibraryStore(): void {
  if (!useSqliteLibrary() || initialized) return;
  getLibraryDb();
  const needsMigration = !isLibraryMigrationComplete();
  migrateLibraryFromJsonIfNeeded();
  if (needsMigration) void backfillEmbeddedMetadataIfNeeded();
  void backfillGpsMetadataIfNeeded();
  backfillNsfwTagsFromAnalysisFlags();
  backfillPhotoDenormalizedFields();
  initialized = true;
}

export function resetLibraryInitForTests(): void {
  initialized = false;
}
