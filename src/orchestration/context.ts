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
import type { LibraryGridController } from '../libraryGrid/useLibraryGrid';

export interface OrchestrationHandlers {
  syncPhotos?: () => Promise<PhotosSyncResult | null>;
  scheduleSyncAiData?: () => void;
  flushSyncAiData?: () => void;
  queueLibrarySyncDelta?: (delta: PhotosSyncResult) => void;
  invalidateReviewStats?: () => void;
  invalidateLocationCounts?: () => void;
  invalidatePeopleQuery?: () => void;
  invalidatePersonDetailPhotos?: () => void;
  reloadReviewQueue?: () => void;
  reloadFaceOverlay?: () => void;
  invalidateSettings?: () => void;
  bootstrapLibraryGrid?: () => void;
  bootstrapPersonDetailGrid?: () => void;
  ensureGridPage?: (sessionKey: string, page: number) => void;
  evictGridOutside?: (sessionKey: string, anchorIndex: number) => void;
  syncPreviewToSelection?: (sessionKey: string, photoId: string, flatIndex: number) => void;
  lookupSelectedPhotos?: (sessionKey: string, photoIds: string[]) => void;
  ensurePreviewPhotoAtIndex?: (sessionKey: string, photoId: string, flatIndex: number) => void;
  loadPreviewPanelData?: (sessionKey: string, photoId: string | null) => void;
  prefetchPhotoThumbs?: (photoIds: string[]) => void;
  handlePreviewDetailsRequested?: (tab?: string, expanded?: boolean) => void;
  handlePhotoMetadataSaved?: (photoId: string) => void;
  handleEditorSaved?: (photoId: string) => void;
  handlePeopleMutated?: (personId?: string, photoId?: string) => void;
  handleScanUnlockPrompt?: (progress: ScanProgress) => void;
  handleAiAnalysisProgress?: (progress: AiProgress) => void;
  handleAiDownloadProgress?: (progress: AiProgress) => void;
  handleReviewAutoAssignProgress?: (progress: AutoAssignProgress) => void;
  applyReviewDelta?: (delta: ReviewDeltaEvent) => void;
  applyClusterProgress?: (event: ClusterProgressEvent) => void;
  applyReviewQueueReady?: (event: ReviewQueueReadyEvent) => void;
}

export interface OrchestrationContext {
  queryClient: QueryClient;
  findTask: (kind: BackgroundTaskKind, status?: BackgroundTaskStatus) => BackgroundTask | undefined;
  getGridController: (sessionKey: string) => LibraryGridController | null;
  registerGridController: (sessionKey: string, controller: LibraryGridController | null) => () => void;
  handlers: OrchestrationHandlers;
  isSourceScanRunning: () => boolean;
  setSourceScanRunning: (running: boolean) => void;
}

export function createOrchestrationContext(
  queryClient: QueryClient,
  findTask: OrchestrationContext['findTask'],
): OrchestrationContext {
  let sourceScanRunning = false;
  const gridControllers = new Map<string, LibraryGridController>();

  return {
    queryClient,
    findTask,
    getGridController: (sessionKey) => gridControllers.get(sessionKey) ?? null,
    registerGridController: (sessionKey, controller) => {
      if (controller) gridControllers.set(sessionKey, controller);
      else gridControllers.delete(sessionKey);
      return () => gridControllers.delete(sessionKey);
    },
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
