import type { OrchestrationBus, OrchestrationPublisher, OrchestrationSubscriber } from './bus';
import type { OrchestrationContext } from './context';
import { registerInlineBypassSubscribers } from './inlineBypass';
import { registerLibraryBusSubscribers } from '../modules/library/orchestration/busSubscribers';
import { registerPeopleBusSubscribers } from '../modules/people/orchestration/busSubscribers';
import {
  registerPhoneSubscribers,
  registerSettingsSubscribers,
  registerTaskSubscribers,
} from './subscribers';

export const ORCHESTRATION_PUBLISHERS: OrchestrationPublisher[] = [  {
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
    id: 'ipc.aiProgressTask',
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
];

export function registerAllOrchestration(bus: OrchestrationBus): () => void {
  registerInlineBypassSubscribers();
  const unsubs: Array<() => void> = [];
  for (const publisher of ORCHESTRATION_PUBLISHERS) {
    unsubs.push(bus.registerPublisher(publisher));
  }
  for (const subscriber of ORCHESTRATION_SUBSCRIBERS) {
    unsubs.push(bus.registerSubscriber(subscriber));
  }
  unsubs.push(registerLibraryBusSubscribers(bus));
  unsubs.push(registerPeopleBusSubscribers(bus));
  unsubs.push(registerPhoneSubscribers(bus));
  unsubs.push(registerSettingsSubscribers(bus));
  unsubs.push(registerTaskSubscribers(bus));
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
