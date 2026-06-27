import {
  bypassStartupBackupUnlock,
  bypassStartupLocations,
  bypassStartupMaintenance,
  bypassStartupMetadata,
  bypassStartupPeople,
  bypassStartupThumbPregen,
} from '../../../src/shared/startupBypass';
import { bootMark, bootTimed } from '../../../src/shared/bootLog';
import { yieldEventLoop } from '../asyncUtils';
import { backfillCaptureDatesIfNeeded } from '../library/captureReextractBackfill';
import { scheduleThumbPregenStartup } from '../thumbPregen';
import { scheduleLibraryMetadataBackfill } from '../library/init';
import type { MediaManagerDeps } from '../services/deps';
import type { ScanService } from '../services/ScanService';
import type { QueryService } from '../services/QueryService';
import type { AiService } from '../services/AiService';
import type { EventChannel } from '../services/types';
import { enqueueStartupJob, enqueueDeferredStartupJob } from './startupJobQueue';

export interface StartupMaintenanceDeps {
  deps: MediaManagerDeps;
  scanService: ScanService;
  queryService: QueryService;
  aiService: AiService;
  emit: (channel: EventChannel, payload: unknown) => void;
}

/** Queue startup maintenance and metadata backfill jobs (serialized, yielding between phases). */
export function scheduleStartupMaintenance(host: StartupMaintenanceDeps): void {
  if (bypassStartupMaintenance()) {
    bootMark('maintenance:all:skipped');
    return;
  }

  const { deps, scanService, queryService, aiService } = host;

  if (!bypassStartupLocations()) {
    enqueueStartupJob('maintenance:purge-orphaned', async () => {
      const removed = await bootTimed('maintenance:purge-orphaned', () =>
        scanService.purgeOrphanedPhotosAsync(),
      );
      if (removed > 0) {
        bootMark('maintenance:purge-orphaned', { removed });
      }
    });

    enqueueStartupJob('maintenance:reconcile-backups', async () => {
      await yieldEventLoop();
      await bootTimed('maintenance:reconcile-backups', async () => {
        scanService.reconcileBackupSessionsOnStartup();
      });
    });
  } else {
    bootMark('maintenance:locations:skipped');
  }

  if (!bypassStartupBackupUnlock()) {
    enqueueStartupJob('maintenance:backup-unlock', async () => {
      await bootTimed('maintenance:backup-unlock', () => scanService.autoUnlockSavedBackups());
    });
  } else {
    bootMark('maintenance:backup-unlock:skipped');
  }

  if (!bypassStartupLocations()) {
    enqueueStartupJob('maintenance:rescan-empty', async () => {
      await bootTimed('maintenance:rescan-empty', async () => {
        scanService.rescanEmptyLocationsOnStartup();
      });
    });
  }

  if (!bypassStartupPeople()) {
    enqueueStartupJob('maintenance:face-reconcile', async () => {
      await yieldEventLoop();
      await bootTimed('maintenance:face-reconcile', async () => {
        aiService.reconcileFacePersonAssignmentsOnStartup();
      });
    });
  } else {
    bootMark('maintenance:people:skipped');
  }

  if (!bypassStartupMetadata()) {
    const locationPathById = new Map(
      deps.settings.get().locations.map((location) => [location.id, location.path]),
    );
    enqueueStartupJob('maintenance:date-backfill', async () => {
      await runDeferredDateBackfill(locationPathById, deps.repositories.metadata, queryService, host.emit);
    });
  } else {
    bootMark('maintenance:date-backfill:skipped');
  }

  scheduleLibraryMetadataBackfill();

  if (!bypassStartupThumbPregen()) {
    enqueueDeferredStartupJob('maintenance:thumb-pregen', async () => {
      bootMark('maintenance:thumb-pregen:scheduled');
      scheduleThumbPregenStartup({
        index: deps.index,
        settings: deps.settings,
      });
    });
  } else {
    bootMark('maintenance:thumb-pregen:skipped');
  }
}

async function runDeferredDateBackfill(
  locationPathById: Map<string, string>,
  metadataStore: import('../repositories').MetadataRepository,
  queryService: QueryService,
  emit: (channel: EventChannel, payload: unknown) => void,
): Promise<void> {
  const DATE_BACKFILL_BATCH = 500;
  let backfilledDates = 0;
  let correctedDates = 0;
  let earliestDates = 0;

  earliestDates = await backfillCaptureDatesIfNeeded();

  for (const batch of metadataStore.iterBackfillCandidates('all', DATE_BACKFILL_BATCH)) {
    const photos = batch.map((row) => row.photo);
    backfilledDates += metadataStore.backfillMissingDateTaken(photos);
    correctedDates += metadataStore.backfillIncorrectDateTaken(photos, locationPathById);
    await yieldEventLoop();
  }
  if (backfilledDates > 0 || correctedDates > 0 || earliestDates > 0) {
    queryService.invalidateCaches();
    emit('photos:changed', null);
  }
}
