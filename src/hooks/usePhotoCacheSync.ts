import { useQueryClient } from '@tanstack/react-query';
import { startTransition, useCallback, useEffect, useRef } from 'react';
import { api } from '../api';
import { useBackgroundTaskActions } from '../context/BackgroundTasks';
import { usePhotoChangeEffect } from '../context/PhotoChangeCoordinator';
import type { PhotosSyncResult } from '../shared/types';
import {
  applyAiPatchesToCache,
  applyAiToListPages,
  applySyncDelta,
  photosListRootKey,
  photosRootKey,
} from './photoCache';

const SYNC_AI_DEBOUNCE_MS = 250;
const SYNC_AI_BULK_DEBOUNCE_MS = 1500;

export function usePhotoCacheSync(onDelta?: (delta: PhotosSyncResult) => void) {
  const queryClient = useQueryClient();
  const { findTask } = useBackgroundTaskActions();
  const revisionRef = useRef(0);
  const aiRevisionRef = useRef(0);
  const syncRequestRef = useRef(0);
  const syncAiDataTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDeltaRef = useRef(onDelta);

  useEffect(() => {
    onDeltaRef.current = onDelta;
  }, [onDelta]);

  const isBulkAnalyzeRunning = useCallback(
    () => findTask('ai-analysis', 'running') !== undefined,
    [findTask],
  );

  const syncPhotos = useCallback(async (): Promise<PhotosSyncResult | null> => {
    const requestId = ++syncRequestRef.current;
    const delta = await api.syncPhotos(revisionRef.current);
    if (requestId !== syncRequestRef.current) return null;
    revisionRef.current = delta.revision;
    const hasChanges = applySyncDelta(queryClient, delta);
    if (hasChanges) {
      onDeltaRef.current?.(delta);
      if (delta.added.length > 0 || delta.removed.length > 0) {
        void queryClient.invalidateQueries({ queryKey: photosRootKey });
      }
    }
    return hasChanges ? delta : null;
  }, [queryClient]);

  const syncAiData = useCallback(
    async (options?: { patchListPages?: boolean }): Promise<boolean> => {
      const delta = await api.syncAiData(aiRevisionRef.current);
      if (delta.updated.length === 0) return false;
      aiRevisionRef.current = delta.revision;
      const patchListPages = options?.patchListPages ?? !isBulkAnalyzeRunning();
      startTransition(() => {
        applyAiPatchesToCache(queryClient, delta.updated);
        if (patchListPages) {
          applyAiToListPages(queryClient, delta.updated);
        }
      });
      return true;
    },
    [queryClient, isBulkAnalyzeRunning],
  );

  const scheduleSyncAiData = useCallback(() => {
    if (syncAiDataTimerRef.current) clearTimeout(syncAiDataTimerRef.current);
    const debounceMs = isBulkAnalyzeRunning() ? SYNC_AI_BULK_DEBOUNCE_MS : SYNC_AI_DEBOUNCE_MS;
    syncAiDataTimerRef.current = setTimeout(() => {
      syncAiDataTimerRef.current = null;
      void syncAiData();
    }, debounceMs);
  }, [syncAiData, isBulkAnalyzeRunning]);

  const flushSyncAiData = useCallback(() => {
    if (syncAiDataTimerRef.current) {
      clearTimeout(syncAiDataTimerRef.current);
      syncAiDataTimerRef.current = null;
    }
    void (async () => {
      const hadUpdates = await syncAiData({ patchListPages: true });
      if (hadUpdates) {
        void queryClient.invalidateQueries({ queryKey: photosListRootKey });
      }
    })();
  }, [syncAiData, queryClient]);

  const scheduleSync = useCallback(() => {
    if (findTask('source-scan', 'running')) return;
    void syncPhotos();
  }, [findTask, syncPhotos]);

  usePhotoChangeEffect(scheduleSync, 150);

  useEffect(() => {
    const unsubAi = api.onAiProgress((p) => {
      if (p.phase === 'photo-done') scheduleSyncAiData();
      else if (p.phase === 'done') flushSyncAiData();
    });

    return () => {
      unsubAi();
      if (syncAiDataTimerRef.current) clearTimeout(syncAiDataTimerRef.current);
    };
  }, [scheduleSyncAiData, flushSyncAiData]);

  return { syncPhotos, syncAiData, scheduleSyncAiData, flushSyncAiData };
}
