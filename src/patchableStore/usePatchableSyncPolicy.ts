import { useCallback, useEffect, useRef } from 'react';
import type { PatchablePagedStoreController, PatchableSyncDelta } from './types';

export type PatchableFullRefreshKind = 'bootstrap' | 'refresh';

export interface UsePatchableSyncPolicyOptions<TItem> {
  debounceMs: (delta: PatchableSyncDelta<TItem>) => number;
  forceBootstrap?: (delta: PatchableSyncDelta<TItem>) => boolean;
  beforeFullRefresh?: (
    kind: PatchableFullRefreshKind,
    delta: PatchableSyncDelta<TItem>,
  ) => Promise<boolean>;
  onFullRefreshDeferred?: (
    kind: PatchableFullRefreshKind,
    delta: PatchableSyncDelta<TItem>,
  ) => void;
}

async function applyPartialDelta<TItem>(
  ctrl: PatchablePagedStoreController<TItem>,
  merged: PatchableSyncDelta<TItem>,
): Promise<void> {
  if (merged.removeIds?.length) {
    await ctrl.applyRemove(merged.removeIds);
  }
  if (merged.insertItems?.length) {
    await ctrl.applyInsert(merged.insertItems);
  }
  if (merged.patches?.length) {
    ctrl.applyPatch(merged.patches);
  }
}

export function usePatchableSyncPolicy<TItem>(
  controller: PatchablePagedStoreController<TItem> | null,
  options: UsePatchableSyncPolicyOptions<TItem>,
): (delta: PatchableSyncDelta<TItem>) => void {
  const controllerRef = useRef(controller);
  controllerRef.current = controller;

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<PatchableSyncDelta<TItem>>({});

  const flush = useCallback(async () => {
    const ctrl = controllerRef.current;
    const pending = pendingRef.current;
    pendingRef.current = {};
    if (!ctrl) return;

    const merged: PatchableSyncDelta<TItem> = pending;
    const opts = optionsRef.current;

    if (opts.forceBootstrap?.(merged)) {
      if (opts.beforeFullRefresh) {
        const ok = await opts.beforeFullRefresh('bootstrap', merged);
        if (!ok) {
          opts.onFullRefreshDeferred?.('bootstrap', merged);
          await applyPartialDelta(ctrl, { ...merged, reset: false });
          return;
        }
      }
      await ctrl.bootstrap();
      return;
    }

    if (merged.reset) {
      if (opts.beforeFullRefresh) {
        const ok = await opts.beforeFullRefresh('refresh', merged);
        if (!ok) {
          opts.onFullRefreshDeferred?.('refresh', merged);
          await applyPartialDelta(ctrl, { ...merged, reset: false });
          return;
        }
      }
      await ctrl.refreshBootstrap();
      return;
    }

    await applyPartialDelta(ctrl, merged);
  }, []);

  const applyDelta = useCallback(
    (delta: PatchableSyncDelta<TItem>) => {
      const prev = pendingRef.current;
      pendingRef.current = {
        reset: prev.reset || delta.reset,
        removeIds: [...(prev.removeIds ?? []), ...(delta.removeIds ?? [])],
        insertItems: [...(prev.insertItems ?? []), ...(delta.insertItems ?? [])],
        patches: [...(prev.patches ?? []), ...(delta.patches ?? [])],
      };

      if (timerRef.current) clearTimeout(timerRef.current);
      const ms = optionsRef.current.debounceMs(delta);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void flush();
      }, ms);
    },
    [flush],
  );

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  return applyDelta;
}
