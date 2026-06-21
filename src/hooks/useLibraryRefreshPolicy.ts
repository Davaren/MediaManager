import { useCallback } from 'react';
import type { PhotosSyncResult, PhotoSummary } from '../shared/types';
import type { PatchableSyncDelta } from '../patchableStore/types';
import { usePatchableSyncPolicy } from '../patchableStore/usePatchableSyncPolicy';
import type { LibraryGridController } from '../libraryGrid/useLibraryGrid';

export interface UseLibraryRefreshPolicyOptions {
  tagFilters: string[];
  debounceMs: (delta: PhotosSyncResult) => number;
}

function mapSyncToDelta(delta: PhotosSyncResult): PatchableSyncDelta<PhotoSummary> {
  return {
    reset: delta.resetCache,
    removeIds: delta.removed,
    insertItems: delta.added,
    patches: delta.updated,
  };
}

export function useLibraryRefreshPolicy(
  controller: LibraryGridController | null,
  options: UseLibraryRefreshPolicyOptions,
): (delta: PhotosSyncResult) => void {
  const { tagFilters } = options;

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

  const applyPatchableDelta = usePatchableSyncPolicy(controller, {
    debounceMs,
    forceBootstrap,
  });

  return useCallback(
    (delta: PhotosSyncResult) => {
      applyPatchableDelta(mapSyncToDelta(delta));
    },
    [applyPatchableDelta],
  );
}
