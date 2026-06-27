import { startTransition } from 'react';
import type { OrchestrationBus, OrchestrationSubscriber } from '../../../orchestration/bus';
import { isRequestSyncPayload, resolveSyncScope, syncScopeAllows } from '../../../orchestration/syncScope';
import type { CatalogSyncScope } from '../../../orchestration/topics';

const CATALOG_SYNC_ON_COMPLETE_KINDS = new Set([
  'source-scan',
  'dupe-scan',
  'organize-apply',
  'ai-analysis',
]);

function requestSyncScope(event: { topic: string; payload: unknown }): CatalogSyncScope {
  if (event.topic !== 'catalog.requestSync' || !isRequestSyncPayload(event.payload)) {
    return 'full';
  }
  return resolveSyncScope(event.payload);
}

export const LIBRARY_BUS_SUBSCRIBERS: OrchestrationSubscriber[] = [
  {
    id: 'photoCatalogSync',
    label: 'Photo catalog sync',
    description: 'syncPhotos + React Query cache patch',
    topics: ['catalog.photosChanged', 'catalog.requestSync'],
    debounceMs: (event) => (event.topic === 'catalog.requestSync' ? 0 : 150),
    debugOrder: 1,
    handle: (ctx, event) => {
      if (event.topic === 'catalog.requestSync') {
        const scope = requestSyncScope(event);
        if (!syncScopeAllows(scope, ['full', 'metadata'])) return;
      }
      if (event.topic !== 'catalog.requestSync' && ctx.isSourceScanRunning()) return;
      void ctx.handlers.syncPhotos?.();
    },
  },
  {
    id: 'locationCounts',
    label: 'Location counts',
    description: 'Invalidate sidebar location counts',
    topics: ['catalog.photosChanged', 'catalog.requestSync'],
    debounceMs: 1500,
    debugOrder: 4,
    handle: (ctx, event) => {
      if (event.topic === 'catalog.requestSync') {
        const scope = requestSyncScope(event);
        if (!syncScopeAllows(scope, 'full')) return;
      }
      if (event.topic !== 'catalog.requestSync' && ctx.isSourceScanRunning()) return;
      ctx.handlers.invalidateLocationCounts?.();
    },
  },
  {
    id: 'libraryGridBootstrapOnScan',
    label: 'Library grid bootstrap on scan',
    description: 'Library grid bootstrap when a source scan task completes',
    topics: ['task.completed'],
    debugOrder: 14,
    handle: (ctx, event) => {
      if (event.payload.kind !== 'source-scan') return;
      startTransition(() => {
        ctx.handlers.bootstrapLibraryGrid?.();
      });
    },
  },
  {
    id: 'selectionPreviewSync',
    label: 'Selection preview sync',
    description: 'Sync preview pane to grid selection',
    topics: ['ui.selectionChanged'],
    debugOrder: 15,
    handle: (ctx, event) => {
      const { sessionKey, anchorId, anchorFlatIndex, previewSync } = event.payload;
      if (!previewSync || !anchorId) return;
      ctx.handlers.syncPreviewToSelection?.(
        sessionKey,
        anchorId,
        anchorFlatIndex != null && anchorFlatIndex >= 0 ? anchorFlatIndex : undefined,
      );
    },
  },
  {
    id: 'previewDetailsUi',
    label: 'Preview details UI',
    description: 'Preview details tab/expand',
    topics: ['ui.previewDetailsRequested'],
    debugOrder: 20,
    handle: (ctx, event) => {
      ctx.handlers.handlePreviewDetailsRequested?.(event.payload.tab, event.payload.expanded);
    },
  },
  {
    id: 'metadataSavedRefresh',
    label: 'Metadata saved refresh',
    description: 'Cache/preview update after metadata save',
    topics: ['ui.photoMetadataSaved'],
    debugOrder: 21,
    handle: (ctx, event) => {
      ctx.handlers.handlePhotoMetadataSaved?.(event.payload.photoId);
    },
  },
  {
    id: 'editorSavedRefresh',
    label: 'Editor saved refresh',
    description: 'Patch grid/preview cache after editor save',
    topics: ['ui.editorSaved'],
    debugOrder: 22,
    handle: (ctx, event) => {
      ctx.handlers.handleEditorSaved?.(event.payload.photoId);
    },
  },
  {
    id: 'catalogSyncOnTaskComplete',
    label: 'Catalog sync on task complete',
    description: 'Catalog sync when catalog-mutating background tasks complete',
    topics: ['task.completed'],
    debugOrder: 31,
    handle: (ctx, event) => {
      if (!CATALOG_SYNC_ON_COMPLETE_KINDS.has(event.payload.kind)) return;
      void ctx.handlers.syncPhotos?.();
    },
  },
];

export function registerLibraryBusSubscribers(bus: OrchestrationBus): () => void {
  const unsubs = LIBRARY_BUS_SUBSCRIBERS.map((subscriber) => bus.registerSubscriber(subscriber));
  return () => {
    for (const unsub of unsubs) unsub();
  };
}
