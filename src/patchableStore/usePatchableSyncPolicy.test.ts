import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePatchableSyncPolicy } from './usePatchableSyncPolicy';
import type { PatchablePagedStoreController } from './types';

function createController(): PatchablePagedStoreController<{ id: string }> {
  return {
    sessionKey: 'k',
    sessionId: 1,
    total: 0,
    meta: {},
    cellRevision: 0,
    loadedCount: 0,
    status: 'ready',
    error: null,
    getCell: vi.fn(),
    getLoadedScopeIds: vi.fn(() => []),
    findCellById: vi.fn(),
    bootstrap: vi.fn(async () => undefined),
    refreshBootstrap: vi.fn(async () => undefined),
    applyPatch: vi.fn(),
    applyRemove: vi.fn(async () => undefined),
    applyInsert: vi.fn(async () => undefined),
    ensureLoadedIndex: vi.fn(async () => undefined),
    ensureIndexRange: vi.fn(async () => undefined),
    ensurePage: vi.fn(async () => undefined),
    evictOutside: vi.fn(),
    refreshMeta: vi.fn(async () => undefined),
  };
}

describe('usePatchableSyncPolicy', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('applies metadata patches without bootstrapping the grid session', async () => {
    const controller = createController();
    const { result } = renderHook(() =>
      usePatchableSyncPolicy(controller, {
        debounceMs: () => 0,
      }),
    );

    result.current({
      patches: [{ id: 'still-heic', name: '015.HEIC' }],
    });

    await vi.runAllTimersAsync();

    expect(controller.applyPatch).toHaveBeenCalledWith([{ id: 'still-heic', name: '015.HEIC' }]);
    expect(controller.bootstrap).not.toHaveBeenCalled();
    expect(controller.refreshBootstrap).not.toHaveBeenCalled();
  });

  it('bootstraps only when forceBootstrap returns true', async () => {
    const controller = createController();
    const { result } = renderHook(() =>
      usePatchableSyncPolicy(controller, {
        debounceMs: () => 0,
        forceBootstrap: (delta) => (delta.removeIds?.length ?? 0) > 0,
      }),
    );

    result.current({
      patches: [{ id: 'still-heic', name: '015.HEIC' }],
    });

    await vi.runAllTimersAsync();

    expect(controller.bootstrap).not.toHaveBeenCalled();

    result.current({
      removeIds: ['companion-mov'],
    });

    await vi.runAllTimersAsync();

    expect(controller.bootstrap).toHaveBeenCalledTimes(1);
  });
});
