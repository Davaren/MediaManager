import * as fs from 'fs';
import type { PhotoChangeScope, PhotoRecord } from '../../src/shared/types';
import { deleteHeicCache } from './heic';
import { deleteMotionCache } from './motionPhotoExtract';
import { deleteVideoCache } from './videoDisplay';
import { purgePhotoArtifacts } from './purgeArtifacts';
import { deleteThumbnail } from './thumbnails';
import type { MediaManagerDeps } from './services/deps';

export interface PhotoChangeRequest {
  photoId: string;
  scope: PhotoChangeScope;
  nextRecord?: PhotoRecord;
  diskPath?: string;
  clearHashes?: boolean;
  clearThumbnail?: boolean;
  clearDisplayCache?: boolean;
  refreshSummary?: boolean;
  scheduleReviewRebuild?: boolean;
  reviewDelayMs?: number;
  remove?: boolean;
  purgeArtifacts?: boolean;
}

export interface ApplyPhotoChangesOptions {
  emit?: boolean;
  flush?: boolean;
}

function statRecord(base: PhotoRecord, diskPath: string): PhotoRecord {
  const stat = fs.statSync(diskPath);
  return {
    ...base,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
  };
}

export function applyPhotoChanges(
  deps: MediaManagerDeps,
  changes: PhotoChangeRequest[],
  options: ApplyPhotoChangesOptions = {},
): void {
  const { index, hashStore } = deps;
  let shouldScheduleReview = false;
  let reviewDelayMs = 1500;

  for (const change of changes) {
    const current = index.get(change.photoId);
    if (!current && !change.nextRecord) continue;

    const locationId = current?.locationId ?? change.nextRecord?.locationId;

    if (change.remove) {
      if (change.purgeArtifacts) {
        purgePhotoArtifacts(change.photoId, locationId);
      }
      index.remove(change.photoId, [change.scope]);
    } else {
      let nextRecord = change.nextRecord ?? current!;
      if (change.diskPath) {
        try {
          nextRecord = statRecord(nextRecord, change.diskPath);
        } catch {
          // Best-effort: keep any in-memory updates even if the stat read fails.
        }
      }
      index.upsert(nextRecord, false, [change.scope]);
      if (change.refreshSummary) {
        const refreshed = index.get(change.photoId);
        if (refreshed) index.upsert(refreshed, false, [change.scope]);
      }
    }

    if (change.clearHashes) hashStore.clearHashesForPhoto(change.photoId);
    if (change.clearThumbnail) deleteThumbnail(change.photoId, locationId);
    if (change.clearDisplayCache) {
      deleteHeicCache(change.photoId, locationId);
      deleteMotionCache(change.photoId, locationId);
      deleteVideoCache(change.photoId, locationId);
    }

    if (change.scheduleReviewRebuild) {
      shouldScheduleReview = true;
      reviewDelayMs = Math.min(reviewDelayMs, change.reviewDelayMs ?? 1500);
    }
  }

  if (options.flush) {
    index.flush();
  }
  if (shouldScheduleReview) {
    deps.scheduleReviewQueueRebuild?.(reviewDelayMs);
  }
  if (options.emit) {
    deps.emit('photos:changed', null);
  }
}
