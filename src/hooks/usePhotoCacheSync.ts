import { useQueryClient } from '@tanstack/react-query';
import { startTransition, useCallback, useEffect, useRef } from 'react';
import { api } from '../api';
import { useBackgroundTasks } from '../context/BackgroundTasks';
import type { PhotosSyncResult } from '../shared/types';
import {
  applyAiPatchesToCache,
  applyAiToListPages,
  applySyncDelta,
  photosRootKey,
} from './photoCache';

export function usePhotoCacheSync(onDelta?: (delta: PhotosSyncResult) => void) {
  const queryClient = useQueryClient();
  const { findTask } = useBackgroundTasks();
  const revisionRef = useRef(0);
  const aiRevisionRef = useRef(0);
  const syncRequestRef = useRef(0);
  const syncAiDataTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDeltaRef = useRef(onDelta);
  onDeltaRef.current = onDelta;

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

  const syncAiData = useCallback(async (): Promise<boolean> => {
    const delta = await api.syncAiData(aiRevisionRef.current);
    if (delta.updated.length === 0) return false;
    aiRevisionRef.current = delta.revision;
    startTransition(() => {
      applyAiPatchesToCache(queryClient, delta.updated);
      applyAiToListPages(queryClient, delta.updated);
    });
    return true;
  }, [queryClient]);

  const scheduleSyncAiData = useCallback(() => {
    if (syncAiDataTimerRef.current) clearTimeout(syncAiDataTimerRef.current);
    syncAiDataTimerRef.current = setTimeout(() => {
      syncAiDataTimerRef.current = null;
      void syncAiData();
    }, 250);
  }, [syncAiData]);

  const flushSyncAiData = useCallback(() => {
    if (syncAiDataTimerRef.current) {
      clearTimeout(syncAiDataTimerRef.current);
      syncAiDataTimerRef.current = null;
    }
    void syncAiData();
  }, [syncAiData]);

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
