import type {
  AiProgress,
  BackgroundTaskKind,
  ClusterProgressEvent,
  ReviewDeltaEvent,
  ReviewQueueReadyEvent,
} from '../shared/types';

/** How broadly a client-initiated sync should refresh downstream subscribers. */
export type CatalogSyncScope =
  | 'full'
  | 'people'
  | 'people-list'
  | 'review'
  | 'metadata';

/** Client-initiated catalog sync request (wizards, manual refresh). */
export interface CatalogRequestSyncPayload {
  reason: string;
  wizardId?: string;
  scope?: CatalogSyncScope;
}

/** People/face mutation after API success. */
export interface CatalogPeopleMutatedPayload {
  personId?: string;
  photoId?: string;
  reason: string;
  scope?: CatalogSyncScope;
}

export interface CatalogPhotosChangedPayload {
  revision?: number;
}

export interface UiSelectionChangedPayload {
  sessionKey: string;
  photoIds: string[];
  anchorId?: string;
  /** Flat library index of the anchor photo (grid row), not index within photoIds. */
  anchorFlatIndex?: number;
  previewSync: boolean;
}

export interface UiPreviewFocusChangedPayload {
  sessionKey: string;
  photoId: string | null;
  flatIndex?: number;
  reason: 'open' | 'navigate' | 'close';
}

export interface UiPhotoMetadataSavedPayload {
  photoId: string;
  fields?: string[];
}

export interface UiPreviewDetailsRequestedPayload {
  tab?: string;
  expanded?: boolean;
}

export interface UiEditorPhotoPayload {
  photoId: string;
}

export interface TaskCompletedPayload {
  kind: BackgroundTaskKind;
  taskId: string;
  result?: unknown;
  error?: string;
}

export interface TopicPayloadMap {
  'catalog.photosChanged': CatalogPhotosChangedPayload;
  'catalog.settingsChanged': Record<string, never>;
  'catalog.aiProgress': AiProgress;
  'catalog.reviewQueueReady': ReviewQueueReadyEvent;
  'catalog.reviewDelta': ReviewDeltaEvent;
  'catalog.clusterProgress': ClusterProgressEvent;
  'catalog.requestSync': CatalogRequestSyncPayload;
  'catalog.peopleMutated': CatalogPeopleMutatedPayload;
  'ui.selectionChanged': UiSelectionChangedPayload;
  'ui.previewFocusChanged': UiPreviewFocusChangedPayload;
  'ui.photoMetadataSaved': UiPhotoMetadataSavedPayload;
  'ui.previewDetailsRequested': UiPreviewDetailsRequestedPayload;
  'ui.editorSaved': UiEditorPhotoPayload;
  'task.scanProgress': import('../shared/types').ScanProgress;
  'task.dupeProgress': import('../shared/types').DupeProgress;
  'task.organizeProgress': import('../shared/types').OrganizeProgress;
  'task.aiProgress': AiProgress;
  'task.repairProgress': import('../shared/types').ImageRepairProgress;
  'task.straightenProgress': import('../shared/types').ImageStraightenProgress;
  'task.metadataEmbedProgress': import('../shared/types').MetadataEmbedProgress;
  'task.phoneBackupExportProgress': import('../shared/types').PhoneBackupExportProgress;
  'task.reviewAutoAssignProgress': import('../shared/types').AutoAssignProgress;
  'task.completed': TaskCompletedPayload;
}

export type OrchestrationTopic = keyof TopicPayloadMap;

export type TopicPayload<T extends OrchestrationTopic> = TopicPayloadMap[T];

export interface OrchestrationEvent<T extends OrchestrationTopic = OrchestrationTopic> {
  topic: T;
  payload: TopicPayload<T>;
  publisherId?: string;
  sessionKey?: string;
}

export function sessionKeyFromEvent(event: OrchestrationEvent): string | undefined {
  const payload = event.payload as { sessionKey?: string };
  return payload.sessionKey ?? event.sessionKey;
}
