import { api } from '../../api';
import type { OrchestrationBus } from './bus';

/** Bridge server IPC (and mobile shim `api.on*`) to orchestration topics. */
export function startIpcEventBridge(bus: OrchestrationBus): () => void {
  const unsubs = [
    api.onPhotosChanged(() => {
      bus.publish('catalog.photosChanged', {}, { publisherId: 'ipc.photosChanged' });
    }),
    api.onSettingsChanged?.(() => {
      bus.publish('catalog.settingsChanged', {}, { publisherId: 'ipc.settingsChanged' });
    }) ?? (() => {}),
    api.onAiProgress((p) => {
      bus.publish('catalog.aiProgress', p, { publisherId: 'ipc.aiProgress' });
      bus.publish('task.aiProgress', p, { publisherId: 'ipc.taskAiProgress' });
    }),
    api.onReviewQueueReady?.((p) => {
      bus.publish('catalog.reviewQueueReady', p, { publisherId: 'ipc.reviewQueueReady' });
    }) ?? (() => {}),
    api.onReviewDelta?.((p) => {
      bus.publish('catalog.reviewDelta', p, { publisherId: 'ipc.reviewDelta' });
    }) ?? (() => {}),
    api.onClusterProgress?.((p) => {
      bus.publish('catalog.clusterProgress', p, { publisherId: 'ipc.clusterProgress' });
    }) ?? (() => {}),
    api.onScanProgress?.((p) => {
      bus.publish('task.scanProgress', p, { publisherId: 'ipc.scanProgress' });
    }) ?? (() => {}),
    api.onDupeProgress?.((p) => {
      bus.publish('task.dupeProgress', p, { publisherId: 'ipc.dupeProgress' });
    }) ?? (() => {}),
    api.onOrganizeProgress?.((p) => {
      bus.publish('task.organizeProgress', p, { publisherId: 'ipc.organizeProgress' });
    }) ?? (() => {}),
    api.onRepairProgress?.((p) => {
      bus.publish('task.repairProgress', p, { publisherId: 'ipc.repairProgress' });
    }) ?? (() => {}),
    api.onStraightenProgress?.((p) => {
      bus.publish('task.straightenProgress', p, { publisherId: 'ipc.straightenProgress' });
    }) ?? (() => {}),
    api.onMetadataEmbedProgress?.((p) => {
      bus.publish('task.metadataEmbedProgress', p, { publisherId: 'ipc.metadataEmbedProgress' });
    }) ?? (() => {}),
    api.onPhoneBackupExportProgress?.((p) => {
      bus.publish('task.phoneBackupExportProgress', p, { publisherId: 'ipc.phoneBackupExportProgress' });
    }) ?? (() => {}),
    api.onAutoAssignProgress?.((p) => {
      bus.publish('task.reviewAutoAssignProgress', p, { publisherId: 'ipc.reviewAutoAssignProgress' });
    }) ?? (() => {}),
  ];

  return () => {
    for (const unsub of unsubs) unsub();
  };
}
