import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createOrchestrationBus } from './bus';
import { resetAllOrchestrationBypass } from './bypass';
import { createOrchestrationContext } from './context';
import { registerAllOrchestration } from './registry';
import type { QueryClient } from '@tanstack/react-query';

function mockQueryClient(): QueryClient {
  return {} as QueryClient;
}

describe('OrchestrationBus', () => {
  beforeEach(() => {
    resetAllOrchestrationBypass();
  });
  it('delivers events to matching subscribers', () => {
    const bus = createOrchestrationBus();
    const ctx = createOrchestrationContext(mockQueryClient(), () => undefined);
    bus.setContext(ctx);
    registerAllOrchestration(bus);

    const syncPhotos = vi.fn();
    ctx.handlers.syncPhotos = syncPhotos;

    bus.publish('catalog.photosChanged', {}, { publisherId: 'ipc.photosChanged' });
    expect(syncPhotos).not.toHaveBeenCalled();

    return new Promise<void>((resolve) => {
      setTimeout(() => {
        expect(syncPhotos).toHaveBeenCalledTimes(1);
        resolve();
      }, 200);
    });
  });

  it('skips subscriber when bypassed', async () => {
    const bus = createOrchestrationBus();
    const ctx = createOrchestrationContext(mockQueryClient(), () => undefined);
    bus.setContext(ctx);
    registerAllOrchestration(bus);

    const syncPhotos = vi.fn();
    ctx.handlers.syncPhotos = syncPhotos;
    bus.setSubscriberBypass('photoCatalogSync', true);

    bus.publish('catalog.photosChanged', {}, { publisherId: 'ipc.photosChanged' });
    await new Promise((r) => setTimeout(r, 200));
    expect(syncPhotos).not.toHaveBeenCalled();
  });

  it('skips publisher when bypassed', async () => {
    const bus = createOrchestrationBus();
    const ctx = createOrchestrationContext(mockQueryClient(), () => undefined);
    bus.setContext(ctx);
    registerAllOrchestration(bus);

    const syncPhotos = vi.fn();
    ctx.handlers.syncPhotos = syncPhotos;
    bus.setPublisherBypass('ipc.photosChanged', true);

    bus.publish('catalog.photosChanged', {}, { publisherId: 'ipc.photosChanged' });
    await new Promise((r) => setTimeout(r, 200));
    expect(syncPhotos).not.toHaveBeenCalled();
  });

  it('suppresses catalog topics while scan running', async () => {
    const bus = createOrchestrationBus();
    const ctx = createOrchestrationContext(mockQueryClient(), () => undefined);
    bus.setContext(ctx);
    registerAllOrchestration(bus);

    const syncPhotos = vi.fn();
    ctx.handlers.syncPhotos = syncPhotos;
    ctx.setSourceScanRunning(true);
    bus.setCatalogSuppressed(true);

    bus.publish('catalog.photosChanged', {}, { publisherId: 'ipc.photosChanged' });
    await new Promise((r) => setTimeout(r, 200));
    expect(syncPhotos).not.toHaveBeenCalled();

    bus.publish('catalog.requestSync', { reason: 'wizard' }, { publisherId: 'client.requestSync' });
    await new Promise((r) => setTimeout(r, 200));
    expect(syncPhotos).toHaveBeenCalledTimes(1);
  });

  it('delivers task.completed to catalog sync subscriber', () => {
    const bus = createOrchestrationBus();
    const ctx = createOrchestrationContext(mockQueryClient(), () => undefined);
    bus.setContext(ctx);
    registerAllOrchestration(bus);

    const syncPhotos = vi.fn();
    ctx.handlers.syncPhotos = syncPhotos;

    bus.publish(
      'task.completed',
      { kind: 'dupe-scan', taskId: 'task-1' },
      { publisherId: 'internal.taskCompleted' },
    );
    expect(syncPhotos).toHaveBeenCalledTimes(1);
  });

  it('scoped requestSync skips catalog sync for people-only scope', async () => {
    const bus = createOrchestrationBus();
    const ctx = createOrchestrationContext(mockQueryClient(), () => undefined);
    bus.setContext(ctx);
    registerAllOrchestration(bus);

    const syncPhotos = vi.fn();
    const invalidatePeople = vi.fn();
    ctx.handlers.syncPhotos = syncPhotos;
    ctx.handlers.invalidatePeopleQuery = invalidatePeople;

    bus.publish(
      'catalog.requestSync',
      { reason: 'people-edit', scope: 'people' },
      { publisherId: 'client.requestSync' },
    );
    await new Promise((r) => setTimeout(r, 250));
    expect(syncPhotos).not.toHaveBeenCalled();
    expect(invalidatePeople).toHaveBeenCalledTimes(1);
  });

  it('photosChanged does not bootstrap library grid directly', async () => {
    const bus = createOrchestrationBus();
    const ctx = createOrchestrationContext(mockQueryClient(), () => undefined);
    bus.setContext(ctx);
    registerAllOrchestration(bus);

    const bootstrapLibraryGrid = vi.fn();
    ctx.handlers.bootstrapLibraryGrid = bootstrapLibraryGrid;

    bus.publish('catalog.photosChanged', {}, { publisherId: 'ipc.photosChanged' });
    await new Promise((r) => setTimeout(r, 250));
    expect(bootstrapLibraryGrid).not.toHaveBeenCalled();
  });

  it('photosChanged does not reload face overlay', async () => {
    const bus = createOrchestrationBus();
    const ctx = createOrchestrationContext(mockQueryClient(), () => undefined);
    bus.setContext(ctx);
    registerAllOrchestration(bus);

    const reloadFaceOverlay = vi.fn();
    ctx.handlers.reloadFaceOverlay = reloadFaceOverlay;

    bus.publish('catalog.photosChanged', {}, { publisherId: 'ipc.photosChanged' });
    await new Promise((r) => setTimeout(r, 250));
    expect(reloadFaceOverlay).not.toHaveBeenCalled();
  });

  it('peopleMutated reloads face overlay for matching photo', async () => {
    const bus = createOrchestrationBus();
    const ctx = createOrchestrationContext(mockQueryClient(), () => undefined);
    bus.setContext(ctx);
    registerAllOrchestration(bus);

    const reloadFaceOverlay = vi.fn();
    ctx.handlers.reloadFaceOverlay = reloadFaceOverlay;

    bus.publish(
      'catalog.peopleMutated',
      { photoId: 'p1', reason: 'face-assigned', scope: 'people' },
      { publisherId: 'client.peopleMutated' },
    );
    await new Promise((r) => setTimeout(r, 250));
    expect(reloadFaceOverlay).toHaveBeenCalledWith('p1');
  });

  it('reviewDelta does not invalidate review stats', async () => {
    const bus = createOrchestrationBus();
    const ctx = createOrchestrationContext(mockQueryClient(), () => undefined);
    bus.setContext(ctx);
    registerAllOrchestration(bus);

    const invalidateReviewStats = vi.fn();
    ctx.handlers.invalidateReviewStats = invalidateReviewStats;

    bus.publish(
      'catalog.reviewDelta',
      {
        faces: [],
        removedIds: ['c1'],
        stats: {
          unassignedFaces: 1,
          suggestedMatches: 0,
          pendingTags: 0,
          placeholderCount: 0,
        },
        badgeCount: 1,
        faceReviewCount: 1,
        tagReviewCount: 0,
      },
      { publisherId: 'ipc.reviewDelta' },
    );
    await new Promise((r) => setTimeout(r, 600));
    expect(invalidateReviewStats).not.toHaveBeenCalled();
  });

  it('peopleMutated without photoId does not reload face overlay', async () => {
    const bus = createOrchestrationBus();
    const ctx = createOrchestrationContext(mockQueryClient(), () => undefined);
    bus.setContext(ctx);
    registerAllOrchestration(bus);

    const reloadFaceOverlay = vi.fn();
    ctx.handlers.reloadFaceOverlay = reloadFaceOverlay;

    bus.publish(
      'catalog.peopleMutated',
      { reason: 'face-assigned', scope: 'people-list' },
      { publisherId: 'client.peopleMutated' },
    );
    await new Promise((r) => setTimeout(r, 250));
    expect(reloadFaceOverlay).not.toHaveBeenCalled();
  });

  it('requestSync review scope does not reload review queue (delta-only sync)', async () => {
    const bus = createOrchestrationBus();
    const ctx = createOrchestrationContext(mockQueryClient(), () => undefined);
    bus.setContext(ctx);
    registerAllOrchestration(bus);

    const reloadReviewQueue = vi.fn();
    ctx.handlers.reloadReviewQueue = reloadReviewQueue;

    bus.publish(
      'catalog.requestSync',
      { reason: 'review-auto-assign-complete', scope: 'review' },
      { publisherId: 'client.requestSync' },
    );
    await new Promise((r) => setTimeout(r, 250));
    expect(reloadReviewQueue).not.toHaveBeenCalled();
  });
});
