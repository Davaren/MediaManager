import { startTransition } from 'react';
import { isSubscriberSkipped } from './bypass';
import type { OrchestrationBus, OrchestrationPublisher, OrchestrationSubscriber } from './bus';
import type { OrchestrationContext } from './context';

export const ORCHESTRATION_PUBLISHERS: OrchestrationPublisher[] = [
  {
    id: 'ipc.photosChanged',
    label: 'IPC photos:changed',
    description: 'Server catalog mutation',
    topic: 'catalog.photosChanged',
    source: 'ipc',
  },
  {
    id: 'ipc.settingsChanged',
    label: 'IPC settings:changed',
    description: 'Server settings mutation',
    topic: 'catalog.settingsChanged',
    source: 'ipc',
  },
  {
    id: 'ipc.aiProgress',
    label: 'IPC ai:progress',
    description: 'AI analysis progress',
    topic: 'catalog.aiProgress',
    source: 'ipc',
  },
  {
    id: 'ipc.reviewQueueReady',
    label: 'IPC ai:reviewQueueReady',
    description: 'Review queue ready',
    topic: 'catalog.reviewQueueReady',
    source: 'ipc',
  },
  {
    id: 'ipc.reviewDelta',
    label: 'IPC ai:reviewDelta',
    description: 'Review queue delta',
    topic: 'catalog.reviewDelta',
    source: 'ipc',
  },
  {
    id: 'ipc.clusterProgress',
    label: 'IPC ai:clusterProgress',
    description: 'Face clustering progress',
    topic: 'catalog.clusterProgress',
    source: 'ipc',
  },
  {
    id: 'client.selectionChanged',
    label: 'Client selection',
    description: 'Grid selection changed',
    topic: 'ui.selectionChanged',
    source: 'client',
  },
  {
    id: 'client.previewFocusChanged',
    label: 'Client preview focus',
    description: 'Preview pane focus changed',
    topic: 'ui.previewFocusChanged',
    source: 'client',
  },
  {
    id: 'client.gridViewportChanged',
    label: 'Client grid viewport',
    description: 'Grid scroll viewport changed',
    topic: 'ui.gridViewportChanged',
    source: 'client',
  },
  {
    id: 'client.gridItemsLoaded',
    label: 'Client grid items loaded',
    description: 'Grid page items loaded',
    topic: 'ui.gridItemsLoaded',
    source: 'client',
  },
  {
    id: 'client.lightboxFocusChanged',
    label: 'Client lightbox focus',
    description: 'Lightbox navigation',
    topic: 'ui.lightboxFocusChanged',
    source: 'client',
  },
  {
    id: 'client.sourceScanCompleted',
    label: 'Client source scan completed',
    description: 'Source scan task finished',
    topic: 'ui.sourceScanCompleted',
    source: 'client',
  },
  {
    id: 'client.requestSync',
    label: 'Client request sync',
    description: 'Wizard or manual catalog sync request',
    topic: 'catalog.requestSync',
    source: 'client',
  },
  {
    id: 'client.peopleMutated',
    label: 'Client people mutated',
    description: 'Face/person edit after API success',
    topic: 'catalog.peopleMutated',
    source: 'client',
  },
  {
    id: 'client.photoMetadataSaved',
    label: 'Client metadata saved',
    description: 'Metadata editor save',
    topic: 'ui.photoMetadataSaved',
    source: 'client',
  },
  {
    id: 'client.previewDetailsRequested',
    label: 'Client preview details',
    description: 'Preview details tab/expand',
    topic: 'ui.previewDetailsRequested',
    source: 'client',
  },
  {
    id: 'client.editorSaved',
    label: 'Client editor saved',
    description: 'Photo editor save completed',
    topic: 'ui.editorSaved',
    source: 'client',
  },
  {
    id: 'client.editorClosed',
    label: 'Client editor closed',
    description: 'Photo editor session closed',
    topic: 'ui.editorClosed',
    source: 'client',
  },
  {
    id: 'ipc.scanProgress',
    label: 'IPC scan:progress',
    description: 'Source scan progress',
    topic: 'task.scanProgress',
    source: 'ipc',
  },
  {
    id: 'ipc.dupeProgress',
    label: 'IPC dupes:progress',
    description: 'Duplicate scan progress',
    topic: 'task.dupeProgress',
    source: 'ipc',
  },
  {
    id: 'ipc.organizeProgress',
    label: 'IPC organize:progress',
    description: 'Organize progress',
    topic: 'task.organizeProgress',
    source: 'ipc',
  },
  {
    id: 'ipc.taskAiProgress',
    label: 'IPC ai:progress (task UI)',
    description: 'AI task progress for BackgroundTasks',
    topic: 'task.aiProgress',
    source: 'ipc',
  },
  {
    id: 'ipc.repairProgress',
    label: 'IPC repair:progress',
    description: 'Image repair progress',
    topic: 'task.repairProgress',
    source: 'ipc',
  },
  {
    id: 'ipc.straightenProgress',
    label: 'IPC straighten:progress',
    description: 'Straighten progress',
    topic: 'task.straightenProgress',
    source: 'ipc',
  },
  {
    id: 'ipc.metadataEmbedProgress',
    label: 'IPC metadata-embed:progress',
    description: 'Metadata embed progress',
    topic: 'task.metadataEmbedProgress',
    source: 'ipc',
  },
  {
    id: 'ipc.phoneBackupExportProgress',
    label: 'IPC phone-backup-export:progress',
    description: 'Phone backup export progress',
    topic: 'task.phoneBackupExportProgress',
    source: 'ipc',
  },
  {
    id: 'ipc.reviewAutoAssignProgress',
    label: 'IPC ai:autoAssignProgress',
    description: 'Review auto-assign progress',
    topic: 'task.reviewAutoAssignProgress',
    source: 'ipc',
  },
  {
    id: 'internal.taskCompleted',
    label: 'Task completed',
    description: 'Background task terminal state',
    topic: 'task.completed',
    source: 'internal',
  },
];

export const ORCHESTRATION_SUBSCRIBERS: OrchestrationSubscriber[] = [
  {
    id: 'photoCatalogSync',
    label: 'Photo catalog sync',
    description: 'syncPhotos + React Query cache patch',
    topics: ['catalog.photosChanged', 'catalog.requestSync'],
    debounceMs: (event) => (event.topic === 'catalog.requestSync' ? 0 : 150),
    debugOrder: 1,
    handle: (ctx, event) => {
      if (event.topic !== 'catalog.requestSync' && ctx.isSourceScanRunning()) return;
      void ctx.handlers.syncPhotos?.();
    },
  },
  {
    id: 'libraryGridRefresh',
    label: 'Library grid refresh',
    description: 'Apply catalog sync delta to grid store (via queueLibrarySyncDelta handler)',
    topics: ['catalog.photosChanged', 'catalog.requestSync'],
    debounceMs: 0,
    debugOrder: 2,
    enabled: () => false,
    handle: () => {
      /* Bypass checked in queueLibrarySyncDelta handler registration */
    },
  },
  {
    id: 'aiDataSync',
    label: 'AI data sync',
    description: 'ai:progress → syncAiData',
    topics: ['catalog.aiProgress'],
    debugOrder: 3,
    handle: (ctx, event) => {
      const p = event.payload;
      if (p.phase === 'photo-done') ctx.handlers.scheduleSyncAiData?.();
      else if (p.phase === 'done') ctx.handlers.flushSyncAiData?.();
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
      if (event.topic !== 'catalog.requestSync' && ctx.isSourceScanRunning()) return;
      ctx.handlers.invalidateLocationCounts?.();
    },
  },
  {
    id: 'reviewPanelLiveDelta',
    label: 'Review panel live delta',
    description: 'Apply review queue delta in ReviewPanel',
    topics: ['catalog.reviewDelta'],
    debugOrder: 5,
    handle: (ctx, event) => {
      ctx.handlers.applyReviewDelta?.(event.payload);
    },
  },
  {
    id: 'reviewPanelClusterProgress',
    label: 'Review panel cluster progress',
    description: 'Apply clustering progress in ReviewPanel',
    topics: ['catalog.clusterProgress'],
    debugOrder: 5,
    handle: (ctx, event) => {
      ctx.handlers.applyClusterProgress?.(event.payload);
    },
  },
  {
    id: 'reviewPanelQueueReady',
    label: 'Review panel queue ready',
    description: 'Apply review queue ready in ReviewPanel',
    topics: ['catalog.reviewQueueReady'],
    debugOrder: 5,
    handle: (ctx, event) => {
      ctx.handlers.applyReviewQueueReady?.(event.payload);
    },
  },
  {
    id: 'reviewStats',
    label: 'Review stats',
    description: 'Invalidate review badge stats',
    topics: ['catalog.photosChanged', 'catalog.reviewQueueReady', 'catalog.reviewDelta', 'catalog.clusterProgress', 'catalog.requestSync', 'catalog.peopleMutated'],
    debounceMs: 500,
    debugOrder: 5,
    handle: (ctx) => {
      ctx.handlers.invalidateReviewStats?.();
    },
  },
  {
    id: 'peopleList',
    label: 'People list',
    description: 'Invalidate people query',
    topics: ['catalog.photosChanged', 'catalog.peopleMutated', 'catalog.requestSync'],
    debounceMs: 200,
    debugOrder: 6,
    handle: (ctx) => {
      ctx.handlers.invalidatePeopleQuery?.();
    },
  },
  {
    id: 'personDetailPhotos',
    label: 'Person detail photos',
    description: 'Bootstrap person detail grid on catalog change',
    topics: ['catalog.photosChanged', 'catalog.requestSync'],
    debounceMs: 200,
    debugOrder: 7,
    handle: (ctx) => {
      ctx.handlers.bootstrapPersonDetailGrid?.();
    },
  },
  {
    id: 'reviewQueue',
    label: 'Review queue',
    description: 'Reload review queue on catalog change',
    topics: ['catalog.photosChanged', 'catalog.requestSync'],
    debounceMs: 200,
    debugOrder: 8,
    handle: (ctx) => {
      ctx.handlers.reloadReviewQueue?.();
    },
  },
  {
    id: 'faceOverlayReload',
    label: 'Face overlay reload',
    description: 'Reload face analysis on catalog change',
    topics: ['catalog.photosChanged', 'catalog.requestSync'],
    debounceMs: 200,
    debugOrder: 9,
    handle: (ctx) => {
      ctx.handlers.reloadFaceOverlay?.();
    },
  },
  {
    id: 'settingsRefetch',
    label: 'Settings refetch',
    description: 'Refetch settings on settings:changed',
    topics: ['catalog.settingsChanged'],
    debounceMs: 500,
    debugOrder: 10,
    handle: (ctx) => {
      ctx.handlers.invalidateSettings?.();
    },
  },
  {
    id: 'gridBootstrap',
    label: 'Grid bootstrap',
    description: 'Patchable store bootstrap on catalog reset',
    topics: ['catalog.photosChanged'],
    debounceMs: 200,
    debugOrder: 11,
    handle: (ctx) => {
      ctx.handlers.bootstrapLibraryGrid?.();
    },
  },
  {
    id: 'gridWindowFetch',
    label: 'Grid window fetch',
    description: 'Lazy page fetch while scrolling',
    topics: ['ui.gridViewportChanged'],
    debugOrder: 12,
    handle: (ctx, event) => {
      const { sessionKey, pages } = event.payload;
      for (const page of pages) {
        ctx.handlers.ensureGridPage?.(sessionKey, page);
      }
    },
  },
  {
    id: 'gridEviction',
    label: 'Grid eviction',
    description: 'Evict cells outside viewport window',
    topics: ['ui.gridViewportChanged'],
    debounceMs: 300,
    debugOrder: 13,
    handle: (ctx, event) => {
      const { sessionKey, firstIndex, lastIndex } = event.payload;
      ctx.handlers.evictGridOutside?.(sessionKey, firstIndex, lastIndex);
    },
  },
  {
    id: 'sourceScanBootstrap',
    label: 'Source scan bootstrap',
    description: 'Library grid bootstrap when source scan completes',
    topics: ['ui.sourceScanCompleted', 'task.completed'],
    debugOrder: 14,
    handle: (ctx, event) => {
      if (event.topic === 'task.completed' && event.payload.kind !== 'source-scan') return;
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
    id: 'selectionLookup',
    label: 'Selection lookup',
    description: 'Fetch selected photo records',
    topics: ['ui.selectionChanged'],
    debugOrder: 16,
    handle: (ctx, event) => {
      ctx.handlers.lookupSelectedPhotos?.(event.payload.sessionKey, event.payload.photoIds);
    },
  },
  {
    id: 'previewPanelLoads',
    label: 'Preview panel loads',
    description: 'Preview pane API loads on focus change',
    topics: ['ui.previewFocusChanged'],
    debugOrder: 17,
    handle: (ctx, event) => {
      ctx.handlers.loadPreviewPanelData?.(event.payload.sessionKey, event.payload.photoId);
      if (event.payload.flatIndex !== undefined && event.payload.photoId) {
        ctx.handlers.ensurePreviewPhotoAtIndex?.(event.payload.sessionKey, event.payload.flatIndex);
      }
    },
  },
  {
    id: 'mediaPrefetch',
    label: 'Media prefetch',
    description: 'Prefetch thumbs for lightbox navigation',
    topics: ['ui.lightboxFocusChanged'],
    debugOrder: 18,
    handle: (ctx, event) => {
      ctx.handlers.prefetchPhotoThumbs?.(event.payload.photoIds);
    },
  },
  {
    id: 'thumbPrefetch',
    label: 'Thumb prefetch',
    description: 'Prefetch thumbs when grid items load',
    topics: ['ui.gridItemsLoaded'],
    debugOrder: 19,
    handle: (ctx, event) => {
      ctx.handlers.prefetchPhotoThumbs?.(event.payload.photoIds);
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
    id: 'metadataSaveChain',
    label: 'Metadata save chain',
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
    id: 'peopleMutatedFollowup',
    label: 'People mutated followup',
    description: 'Downstream updates after people mutation',
    topics: ['catalog.peopleMutated'],
    debugOrder: 23,
    handle: (ctx, event) => {
      ctx.handlers.handlePeopleMutated?.(event.payload.personId, event.payload.photoId);
    },
  },
  {
    id: 'scanUnlockPrompt',
    label: 'Scan unlock prompt',
    description: 'Backup unlock prompt on scan progress',
    topics: ['task.scanProgress'],
    debugOrder: 30,
    handle: (ctx, event) => {
      ctx.handlers.handleScanUnlockPrompt?.(event.payload);
    },
  },
  {
    id: 'taskCompletedCatalog',
    label: 'Task completed catalog',
    description: 'Catalog sync when background tasks complete',
    topics: ['task.completed'],
    debugOrder: 31,
    handle: (ctx, event) => {
      const { kind } = event.payload;
      if (kind === 'source-scan' || kind === 'dupe-scan' || kind === 'organize' || kind === 'ai-analysis') {
        void ctx.handlers.syncPhotos?.();
      }
    },
  },
  {
    id: 'aiAnalysisSpinner',
    label: 'AI analysis spinner',
    description: 'Per-photo analysis progress UI',
    topics: ['catalog.aiProgress'],
    debugOrder: 32,
    handle: (ctx, event) => {
      ctx.handlers.handleAiAnalysisProgress?.(event.payload);
    },
  },
  {
    id: 'aiDownloadProgress',
    label: 'AI download progress',
    description: 'AI model download UI in settings',
    topics: ['task.aiProgress'],
    debugOrder: 33,
    handle: (ctx, event) => {
      ctx.handlers.handleAiDownloadProgress?.(event.payload);
    },
  },
  {
    id: 'reviewAutoAssignProgress',
    label: 'Review auto-assign progress',
    description: 'Review panel auto-assign progress bar',
    topics: ['task.reviewAutoAssignProgress'],
    debugOrder: 34,
    handle: (ctx, event) => {
      ctx.handlers.handleReviewAutoAssignProgress?.(event.payload);
    },
  },
];

export function registerAllOrchestration(bus: OrchestrationBus): () => void {
  const unsubs: Array<() => void> = [];
  for (const publisher of ORCHESTRATION_PUBLISHERS) {
    unsubs.push(bus.registerPublisher(publisher));
  }
  for (const subscriber of ORCHESTRATION_SUBSCRIBERS) {
    unsubs.push(bus.registerSubscriber(subscriber));
  }
  return () => {
    for (const unsub of unsubs) unsub();
  };
}

export function registerOrchestrationOnContext(
  bus: OrchestrationBus,
  ctx: OrchestrationContext,
): () => void {
  bus.setContext(ctx);
  return registerAllOrchestration(bus);
}
