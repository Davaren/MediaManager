import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import { api } from '../api';
import type {
  ClusterProgressEvent,
  ReviewDeltaEvent,
  ReviewQueueReadyEvent,
  ReviewQueueStats,
  UnifiedReviewQueue,
} from '../shared/types';
import {
  applyReviewSyncDelta,
  createReviewSyncTombstones,
  mapClusterProgressEvent,
  mapFullQueueToDelta,
  mapReviewDeltaEvent,
  mapTagReviewChange,
  reviewItemCount,
  reviewSyncDebounceMs,
  shouldIgnoreReviewSyncDelta,
  type ReviewSyncDelta,
  type ReviewSyncTombstones,
} from '../reviewQueue/reviewQueueSync';

export const EXTERNAL_RELOAD_SKIP_MS = 2500;

/** Full queue fetch modes — all other updates use targeted deltas only. */
export type ReviewQueueLoadMode = 'initial' | 'refresh';

export interface ReviewQueueController {
  getQueue: () => UnifiedReviewQueue | null;
  setQueue: (updater: (prev: UnifiedReviewQueue | null) => UnifiedReviewQueue | null) => void;
  onBadgeChange: (count: number) => void;
  setQueueBuilding: (building: boolean) => void;
  setClusterProgress: (updater: (prev: import('../shared/types').ClusterProgress | null) => import('../shared/types').ClusterProgress | null) => void;
  setLoading: (loading: boolean) => void;
  initialStats?: ReviewQueueStats;
  likenessApplyInFlightRef: MutableRefObject<boolean>;
}

export interface UseReviewQueueSyncPolicyResult {
  applyDelta: (delta: ReviewSyncDelta) => void;
  applyReviewDeltaEvent: (event: ReviewDeltaEvent) => void;
  applyTagReviewChange: (tag: string, affectedPhotoIds?: string[]) => void;
  applyClusterProgress: (event: ClusterProgressEvent) => void;
  applyQueueReady: (payload: ReviewQueueReadyEvent) => void;
  applyOptimisticFaceRemoval: (clusterId: string) => void;
  applyFullQueue: (queue: UnifiedReviewQueue, mode: ReviewQueueLoadMode) => void;
  load: (mode: ReviewQueueLoadMode) => Promise<void>;
  isIncrementalSessionActive: () => boolean;
  tombstones: ReviewSyncTombstones;
  clearTombstones: () => void;
  extendSkipWindow: () => void;
}

function mergeClusterProgress(
  prev: import('../shared/types').ClusterProgress | null,
  next: import('../shared/types').ClusterProgress,
): import('../shared/types').ClusterProgress {
  if (prev && prev.total === next.total && next.done < prev.done) return prev;
  return next;
}

export function useReviewQueueSyncPolicy(
  controller: ReviewQueueController,
): UseReviewQueueSyncPolicyResult {
  const controllerRef = useRef(controller);
  controllerRef.current = controller;

  const skipExternalReloadUntilRef = useRef(0);
  const tombstonesRef = useRef<ReviewSyncTombstones>(createReviewSyncTombstones());

  const extendSkipWindow = useCallback(() => {
    skipExternalReloadUntilRef.current = Date.now() + EXTERNAL_RELOAD_SKIP_MS;
  }, []);

  const isIncrementalSessionActive = useCallback(() => {
    return Date.now() < skipExternalReloadUntilRef.current;
  }, []);

  const clearTombstones = useCallback(() => {
    tombstonesRef.current = createReviewSyncTombstones();
  }, []);

  const applyDeltaInternal = useCallback((delta: ReviewSyncDelta) => {
    const ctrl = controllerRef.current;
    if (shouldIgnoreReviewSyncDelta(delta, tombstonesRef.current)) return;

    if (!delta.reset) {
      extendSkipWindow();
    }

    let badgeCount = delta.badgeCount;
    ctrl.setQueue((prev) => {
      const next = applyReviewSyncDelta(prev, delta, tombstonesRef.current);
      if (next) badgeCount = reviewItemCount(next);
      return next;
    });

    if (badgeCount != null) {
      ctrl.onBadgeChange(badgeCount);
    }

    if (!delta.partial) {
      ctrl.setQueueBuilding(false);
      ctrl.setClusterProgress(() => null);
    }
    ctrl.setLoading(false);
  }, [extendSkipWindow]);

  const applyDelta = useCallback(
    (delta: ReviewSyncDelta) => {
      applyDeltaInternal(delta);
    },
    [applyDeltaInternal],
  );

  const applyReviewDeltaEvent = useCallback(
    (event: ReviewDeltaEvent) => {
      const prev = controllerRef.current.getQueue();
      applyDeltaInternal({ ...mapReviewDeltaEvent(event, prev), partial: false });
    },
    [applyDeltaInternal],
  );

  const applyTagReviewChange = useCallback(
    (tag: string, affectedPhotoIds?: string[]) => {
      const prev = controllerRef.current.getQueue();
      const mapped = mapTagReviewChange(tag, affectedPhotoIds, prev);
      if (mapped) applyDeltaInternal(mapped);
    },
    [applyDeltaInternal],
  );

  const applyOptimisticFaceRemoval = useCallback(
    (clusterId: string) => {
      const prev = controllerRef.current.getQueue();
      if (!prev) return;
      applyDeltaInternal({
        faceRemovals: [clusterId],
        partial: false,
        stats: {
          ...prev.stats,
          unassignedFaces: Math.max(0, prev.stats.unassignedFaces - 1),
        },
      });
    },
    [applyDeltaInternal],
  );

  const applyClusterProgress = useCallback(
    (event: ClusterProgressEvent) => {
      const ctrl = controllerRef.current;
      if (ctrl.likenessApplyInFlightRef.current) return;
      if (isIncrementalSessionActive()) return;

      const prev = ctrl.getQueue();
      // Once the queue has items, ignore streaming rebuild batches (assign uses deltas).
      if (event.partial && prev && prev.faces.length > 0) {
        return;
      }

      ctrl.setClusterProgress((prevProgress) => mergeClusterProgress(prevProgress, event.progress));
      ctrl.setQueueBuilding(event.partial);

      const mapped = mapClusterProgressEvent(event, prev, tombstonesRef.current);
      applyDeltaInternal({ ...mapped, partial: event.partial });
    },
    [applyDeltaInternal, isIncrementalSessionActive],
  );

  const applyQueueReady = useCallback(
    (payload: ReviewQueueReadyEvent) => {
      const ctrl = controllerRef.current;
      if (ctrl.likenessApplyInFlightRef.current) return;

      ctrl.setQueueBuilding(false);
      ctrl.setClusterProgress(() => null);

      const current = ctrl.getQueue();
      if (current || isIncrementalSessionActive()) {
        if (current) {
          ctrl.setQueue((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              stats: {
                ...prev.stats,
                unassignedFaces: payload.unassignedFaces,
                pendingTags: payload.pendingTags,
                placeholderCount: payload.placeholderCount,
              },
            };
          });
          ctrl.onBadgeChange(payload.badgeCount);
        }
        return;
      }

      void loadRef.current('initial');
    },
    [isIncrementalSessionActive],
  );

  const applyFullQueue = useCallback(
    (queue: UnifiedReviewQueue, mode: ReviewQueueLoadMode) => {
      clearTombstones();
      applyDeltaInternal({
        ...mapFullQueueToDelta(queue),
        reset: mode === 'refresh',
        fullQueue: queue,
      });
      controllerRef.current.setQueueBuilding(!!queue.partial);
    },
    [applyDeltaInternal, clearTombstones],
  );

  const loadRef = useRef<(mode: ReviewQueueLoadMode) => Promise<void>>(async () => {});

  const load = useCallback(async (mode: ReviewQueueLoadMode) => {
    const ctrl = controllerRef.current;

    if (mode === 'initial') {
      ctrl.setLoading(true);
      ctrl.setQueueBuilding(true);
      clearTombstones();
    } else {
      ctrl.setQueueBuilding(true);
      ctrl.setClusterProgress(() => null);
      clearTombstones();
    }

    const statsPromise =
      mode === 'initial' && ctrl.initialStats
        ? Promise.resolve(ctrl.initialStats)
        : api.getReviewQueueStats();
    const queuePromise =
      mode === 'refresh' ? api.refreshFaceReviewQueue() : api.getFaceReviewQueue();
    const [stats, reviewQueue] = await Promise.all([statsPromise, queuePromise]);

    ctrl.setQueueBuilding(!stats.queueReady);
    if (stats.facesProcessed !== undefined && stats.facesTotal !== undefined) {
      ctrl.setClusterProgress((prev) =>
        mergeClusterProgress(prev, {
          phase: 'clustering',
          done: stats.facesProcessed!,
          total: stats.facesTotal!,
          clustersReady: stats.clustersReady ?? 0,
        }),
      );
    }

    applyDeltaInternal({
      ...mapFullQueueToDelta(reviewQueue),
      reset: mode === 'refresh',
      fullQueue: reviewQueue,
    });

    if (!reviewQueue.partial) {
      ctrl.setClusterProgress(() => null);
    }

    if (mode === 'initial') {
      ctrl.setLoading(false);
    }
  }, [applyDeltaInternal, clearTombstones]);

  loadRef.current = load;

  return {
    applyDelta,
    applyReviewDeltaEvent,
    applyTagReviewChange,
    applyClusterProgress,
    applyQueueReady,
    applyOptimisticFaceRemoval,
    applyFullQueue,
    load,
    isIncrementalSessionActive,
    tombstones: tombstonesRef.current,
    clearTombstones,
    extendSkipWindow,
  };
}

export { reviewSyncDebounceMs };
