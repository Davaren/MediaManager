import { useCallback, useEffect, useRef, useState } from 'react';
import { confirmAsync, toastInfo } from '../lib/globalFeedback';
import type { LibraryGridController } from '../libraryGrid/useLibraryGrid';

export type LibraryGridFullRefreshKind = 'bootstrap' | 'refresh';

export interface PendingLibraryGridRefresh {
  kind: LibraryGridFullRefreshKind;
  reason: string;
}

export interface UseLibraryGridRefreshGateResult {
  pendingRefresh: PendingLibraryGridRefresh | null;
  confirmBeforeFullRefresh: (
    kind: LibraryGridFullRefreshKind,
    reason: string,
  ) => Promise<boolean>;
  applyPendingRefresh: () => Promise<void>;
  dismissPendingRefresh: () => void;
  onFullRefreshDeferred: (kind: LibraryGridFullRefreshKind, reason: string) => void;
}

const DEFAULT_REASON =
  'The library has changed. Refresh the grid to see the latest photos.';

function refreshMessage(kind: LibraryGridFullRefreshKind, reason: string): string {
  return reason || DEFAULT_REASON;
}

export function useLibraryGridRefreshGate(
  libraryGrid: LibraryGridController | null,
): UseLibraryGridRefreshGateResult {
  const hasLoadedRef = useRef(false);
  const [pendingRefresh, setPendingRefresh] = useState<PendingLibraryGridRefresh | null>(null);

  useEffect(() => {
    if (!libraryGrid) return;
    if (libraryGrid.status === 'ready' && libraryGrid.loadedCount > 0) {
      hasLoadedRef.current = true;
    }
    if (libraryGrid.status === 'idle') {
      hasLoadedRef.current = false;
    }
  }, [libraryGrid?.status, libraryGrid?.loadedCount]);

  const confirmBeforeFullRefresh = useCallback(
    async (kind: LibraryGridFullRefreshKind, reason: string): Promise<boolean> => {
      if (!hasLoadedRef.current) return true;

      const ok = await confirmAsync({
        title: 'Refresh library grid?',
        message: refreshMessage(kind, reason),
        confirmLabel: 'Refresh now',
        cancelLabel: 'Later',
      });

      if (!ok) {
        setPendingRefresh({ kind, reason });
        toastInfo('Library refresh postponed. Use "Refresh now" in the library when you are ready.');
      }

      return ok;
    },
    [],
  );

  const onFullRefreshDeferred = useCallback((kind: LibraryGridFullRefreshKind, reason: string) => {
    setPendingRefresh((prev) => prev ?? { kind, reason });
  }, []);

  const applyPendingRefresh = useCallback(async () => {
    if (!libraryGrid || !pendingRefresh) return;
    const { kind } = pendingRefresh;
    setPendingRefresh(null);
    if (kind === 'bootstrap') {
      await libraryGrid.bootstrap();
    } else {
      await libraryGrid.refreshBootstrap();
    }
  }, [libraryGrid, pendingRefresh]);

  const dismissPendingRefresh = useCallback(() => {
    setPendingRefresh(null);
  }, []);

  return {
    pendingRefresh,
    confirmBeforeFullRefresh,
    applyPendingRefresh,
    dismissPendingRefresh,
    onFullRefreshDeferred,
  };
}