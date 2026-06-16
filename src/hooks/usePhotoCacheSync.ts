import { useQueryClient } from '@tanstack/react-query';
import { startTransition, useCallback, useEffect, useRef } from 'react';
import { api } from '../api';
import { useBackgroundTasks } from '../context/BackgroundTasks';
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
  const { findTask } = useBackgroundTasks();
  const revisionRef = useRef(0);
  const aiRevisionRef = useRef(0);
  const syncRequestRef = useRef(0);
  const syncAiDataTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDeltaRef = useRef(onDelta);
  onDeltaRef.current = onDelta;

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
      void queryClient.invalidateQueries({ queryKey: photosRootKey });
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

  useEffect(() => {
    const debounceTimer = { current: null as ReturnType<typeof setTimeout> | null };

    const scheduleSync = () => {
      if (findTask('source-scan', 'running')) return;
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      debounceTimer.current = setTimeout(() => {
        void syncPhotos();
      }, 150);
    };

    const unsubChanged = api.onPhotosChanged(scheduleSync);
    const unsubAi = api.onAiProgress((p) => {
      if (p.phase === 'photo-done') scheduleSyncAiData();
      else if (p.phase === 'done') flushSyncAiData();
    });

    return () => {
      unsubChanged();
      unsubAi();
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      if (syncAiDataTimerRef.current) clearTimeout(syncAiDataTimerRef.current);
    };
  }, [syncPhotos, scheduleSyncAiData, flushSyncAiData, findTask]);

  return { syncPhotos, syncAiData, scheduleSyncAiData, flushSyncAiData };
}
