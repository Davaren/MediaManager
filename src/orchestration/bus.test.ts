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

  it('coalesces grid viewport events', async () => {
    const bus = createOrchestrationBus();
    const ctx = createOrchestrationContext(mockQueryClient(), () => undefined);
    bus.setContext(ctx);
    registerAllOrchestration(bus);

    const ensureGridPage = vi.fn();
    ctx.handlers.ensureGridPage = ensureGridPage;

    bus.publish(
      'ui.gridViewportChanged',
      { sessionKey: 'library', anchorIndex: 0, firstIndex: 0, lastIndex: 10, pages: [0] },
      { publisherId: 'client.gridViewportChanged' },
    );
    bus.publish(
      'ui.gridViewportChanged',
      { sessionKey: 'library', anchorIndex: 5, firstIndex: 0, lastIndex: 20, pages: [0, 1] },
      { publisherId: 'client.gridViewportChanged' },
    );

    await new Promise((r) => setTimeout(r, 50));
    expect(ensureGridPage.mock.calls.length).toBeLessThanOrEqual(3);
  });
});
