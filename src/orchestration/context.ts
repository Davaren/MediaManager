import type { QueryClient } from '@tanstack/react-query';
import type {
  AiProgress,
  AutoAssignProgress,
  BackgroundTask,
  BackgroundTaskKind,
  BackgroundTaskStatus,
  ClusterProgressEvent,
  PhotosSyncResult,
  ReviewDeltaEvent,
  ReviewQueueReadyEvent,
  ScanProgress,
} from '../shared/types';

export interface OrchestrationHandlers {
  syncPhotos?: () => Promise<PhotosSyncResult | null>;
  scheduleSyncAiData?: () => void;
  flushSyncAiData?: () => void;
  queueLibrarySyncDelta?: (delta: PhotosSyncResult) => void;
  invalidateReviewStats?: () => void;
  invalidateLocationCounts?: () => void;
  invalidatePeopleQuery?: () => void;
  reloadReviewQueue?: () => void;
  reloadFaceOverlay?: (photoId?: string) => void;
  invalidateSettings?: () => void;
  bootstrapLibraryGrid?: () => void;
  bootstrapPersonDetailGrid?: (personId?: string) => void;
  syncPreviewToSelection?: (sessionKey: string, photoId: string, flatIndex: number) => void;
  ensurePreviewPhotoAtIndex?: (sessionKey: string, photoId: string, flatIndex: number) => void;
  handlePreviewDetailsRequested?: (tab?: string, expanded?: boolean) => void;
  handlePhotoMetadataSaved?: (photoId: string) => void;
  handleEditorSaved?: (photoId: string) => void;
  handleScanUnlockPrompt?: (progress: ScanProgress) => void;
  handleAiAnalysisProgress?: (progress: AiProgress) => void;
  handleAiDownloadProgress?: (progress: AiProgress) => void;
  handleReviewAutoAssignProgress?: (progress: AutoAssignProgress) => void;
  applyReviewDelta?: (delta: ReviewDeltaEvent) => void;
  applyClusterProgress?: (event: ClusterProgressEvent) => void;
  applyReviewQueueReady?: (event: ReviewQueueReadyEvent) => void;
  isReviewIncrementalActive?: () => boolean;
}

export interface OrchestrationContext {
  queryClient: QueryClient;
  findTask: (kind: BackgroundTaskKind, status?: BackgroundTaskStatus) => BackgroundTask | undefined;
  handlers: OrchestrationHandlers;
  isSourceScanRunning: () => boolean;
  setSourceScanRunning: (running: boolean) => void;
}

export function createOrchestrationContext(
  queryClient: QueryClient,
  findTask: OrchestrationContext['findTask'],
): OrchestrationContext {
  let sourceScanRunning = false;

  return {
    queryClient,
    findTask,
    handlers: {},
    isSourceScanRunning: () => sourceScanRunning,
    setSourceScanRunning: (running) => {
      sourceScanRunning = running;
    },
  };
}

export function patchOrchestrationHandlers(
  ctx: OrchestrationContext,
  patch: Partial<OrchestrationHandlers>,
): () => void {
  const prev: Partial<OrchestrationHandlers> = {};
  for (const key of Object.keys(patch) as (keyof OrchestrationHandlers)[]) {
    prev[key] = ctx.handlers[key];
    const next = patch[key];
    if (next === undefined) delete ctx.handlers[key];
    else ctx.handlers[key] = next;
  }
  return () => {
    for (const key of Object.keys(patch) as (keyof OrchestrationHandlers)[]) {
      if (prev[key] === undefined) delete ctx.handlers[key];
      else ctx.handlers[key] = prev[key];
    }
  };
}
