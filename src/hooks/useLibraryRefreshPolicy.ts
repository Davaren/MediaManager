import { useCallback } from 'react';
import type { PhotosSyncResult, PhotoSummary } from '../shared/types';
import type { PatchableSyncDelta } from '../patchableStore/types';
import {
  usePatchableSyncPolicy,
  type PatchableFullRefreshKind,
} from '../patchableStore/usePatchableSyncPolicy';
import type { LibraryGridController } from '../libraryGrid/useLibraryGrid';

export interface UseLibraryRefreshPolicyOptions {
  tagFilters: string[];
  debounceMs: (delta: PhotosSyncResult) => number;
  beforeFullRefresh?: (
    kind: PatchableFullRefreshKind,
    reason: string,
  ) => Promise<boolean>;
  onFullRefreshDeferred?: (kind: PatchableFullRefreshKind, reason: string) => void;
}

function mapSyncToDelta(delta: PhotosSyncResult): PatchableSyncDelta<PhotoSummary> {
  return {
    reset: delta.resetCache,
    removeIds: delta.removed,
    insertItems: delta.added,
    patches: delta.updated,
  };
}

function refreshReason(kind: PatchableFullRefreshKind, delta: PatchableSyncDelta<PhotoSummary>): string {
  if (kind === 'refresh' || delta.reset) {
    return 'The catalog was rebuilt. Refresh the library grid to load the latest data.';
  }
  if ((delta.removeIds?.length ?? 0) > 0) {
    return 'Photos were removed from the library. Refresh the grid to update your filtered view.';
  }
  return 'The library has changed. Refresh the grid to see the latest photos.';
}

export function useLibraryRefreshPolicy(
  controller: LibraryGridController | null,
  options: UseLibraryRefreshPolicyOptions,
): (delta: PhotosSyncResult) => void {
  const { tagFilters, beforeFullRefresh, onFullRefreshDeferred } = options;

  const forceBootstrap = useCallback(
    (syncDelta: PatchableSyncDelta<PhotoSummary>) => {
      if (tagFilters.length > 0 && (syncDelta.removeIds?.length ?? 0) > 0) return true;
      return false;
    },
    [tagFilters],
  );

  const debounceMs = useCallback(
    (syncDelta: PatchableSyncDelta<PhotoSummary>) => {
      const fakeResult: PhotosSyncResult = {
        revision: 0,
        added: syncDelta.insertItems ?? [],
        updated: syncDelta.patches ?? [],
        removed: syncDelta.removeIds ?? [],
        resetCache: syncDelta.reset,
      };
      return options.debounceMs(fakeResult);
    },
    [options],
  );

  const patchableBeforeFullRefresh = useCallback(
    async (kind: PatchableFullRefreshKind, delta: PatchableSyncDelta<PhotoSummary>) => {
      if (!beforeFullRefresh) return true;
      return beforeFullRefresh(kind, refreshReason(kind, delta));
    },
    [beforeFullRefresh],
  );

  const patchableOnFullRefreshDeferred = useCallback(
    (kind: PatchableFullRefreshKind, delta: PatchableSyncDelta<PhotoSummary>) => {
      onFullRefreshDeferred?.(kind, refreshReason(kind, delta));
    },
    [onFullRefreshDeferred],
  );

  const applyPatchableDelta = usePatchableSyncPolicy(controller, {
    debounceMs,
    forceBootstrap,
    beforeFullRefresh: beforeFullRefresh ? patchableBeforeFullRefresh : undefined,
    onFullRefreshDeferred: onFullRefreshDeferred ? patchableOnFullRefreshDeferred : undefined,
  });

  return useCallback(
    (delta: PhotosSyncResult) => {
      applyPatchableDelta(mapSyncToDelta(delta));
    },
    [applyPatchableDelta],
  );
}
