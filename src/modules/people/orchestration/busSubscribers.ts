import type { OrchestrationBus, OrchestrationSubscriber } from '../../../orchestration/bus';
import { PERSON_DETAIL_SESSION_KEY } from '../../../orchestration/sessionKeys';
import { isRequestSyncPayload, resolveSyncScope, syncScopeAllows } from '../../../orchestration/syncScope';
import type { CatalogPeopleMutatedPayload, CatalogSyncScope } from '../../../orchestration/topics';

function requestSyncScope(event: { topic: string; payload: unknown }): CatalogSyncScope {
  if (event.topic !== 'catalog.requestSync' || !isRequestSyncPayload(event.payload)) {
    return 'full';
  }
  return resolveSyncScope(event.payload);
}

function peopleMutatedScope(payload: CatalogPeopleMutatedPayload): CatalogSyncScope {
  return resolveSyncScope(payload);
}

export const PEOPLE_BUS_SUBSCRIBERS: OrchestrationSubscriber[] = [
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
    topics: ['catalog.photosChanged', 'catalog.requestSync'],
    debounceMs: 500,
    debugOrder: 5,
    handle: (ctx, event) => {
      if (event.topic === 'catalog.requestSync') {
        const scope = requestSyncScope(event);
        if (!syncScopeAllows(scope, ['full', 'people', 'review'])) return;
      }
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
    handle: (ctx, event) => {
      if (event.topic === 'catalog.requestSync') {
        const scope = requestSyncScope(event);
        if (!syncScopeAllows(scope, ['full', 'people', 'review', 'people-list'])) return;
      }
      if (event.topic === 'catalog.peopleMutated') {
        const scope = peopleMutatedScope(event.payload);
        if (!syncScopeAllows(scope, ['full', 'people', 'review', 'people-list'])) return;
      }
      ctx.handlers.invalidatePeopleQuery?.();
    },
  },
  {
    id: 'personDetailPhotos',
    label: 'Person detail photos',
    description: 'Bootstrap person detail grid on scoped catalog sync or people mutation',
    topics: ['catalog.requestSync', 'catalog.peopleMutated'],
    debounceMs: 200,
    debugOrder: 7,
    handle: (ctx, event) => {
      if (event.topic === 'catalog.requestSync') {
        const scope = requestSyncScope(event);
        if (!syncScopeAllows(scope, ['full', 'people'])) return;
        ctx.handlers.bootstrapPersonDetailGrid?.();
        return;
      }
      if (event.topic === 'catalog.peopleMutated') {
        const scope = peopleMutatedScope(event.payload);
        if (!syncScopeAllows(scope, ['full', 'people'])) return;
        if (
          event.payload.reason === 'face-assigned' ||
          event.payload.reason === 'tag-review-changed'
        ) {
          return;
        }
        ctx.handlers.bootstrapPersonDetailGrid?.(event.payload.personId);
      }
    },
  },
  {
    id: 'faceOverlayReload',
    label: 'Face overlay reload',
    description: 'Reload face analysis when people or metadata changes affect the open photo',
    topics: ['catalog.peopleMutated', 'ui.photoMetadataSaved'],
    debounceMs: 200,
    debugOrder: 9,
    handle: (ctx, event) => {
      if (event.topic === 'catalog.peopleMutated') {
        if (!event.payload.photoId) return;
        ctx.handlers.reloadFaceOverlay?.(event.payload.photoId);
        return;
      }
      ctx.handlers.reloadFaceOverlay?.(event.payload.photoId);
    },
  },
  {
    id: 'personDetailSelectionSync',
    label: 'Person detail selection sync',
    description: 'Sync person detail grid selection to assistant context',
    topics: ['ui.selectionChanged'],
    debugOrder: 16,
    handle: (ctx, event) => {
      if (event.payload.sessionKey !== PERSON_DETAIL_SESSION_KEY) return;
      ctx.handlers.syncPersonDetailSelection?.(event.payload.photoIds);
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

export function registerPeopleBusSubscribers(bus: OrchestrationBus): () => void {
  const unsubs = PEOPLE_BUS_SUBSCRIBERS.map((subscriber) => bus.registerSubscriber(subscriber));
  return () => {
    for (const unsub of unsubs) unsub();
  };
}
