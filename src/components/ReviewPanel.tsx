import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { useOrchestrationPublish } from '../orchestration/OrchestrationProvider';
import { usePeopleQuery } from '../hooks/useDataQueries';
import { usePhotoLookup } from '../hooks/usePhotoLookup';
import { useResize } from '../hooks/useResize';
import { useViewport } from '../hooks/useViewport';
import { confirmAsync, toastSuccess } from '../lib/globalFeedback';
import { isCompactLayout } from '../platform';
import FaceReviewCard, { type FaceReviewFilter } from './FaceReviewCard';
import TagReviewCard from './TagReviewCard';
import AutoAssignPresetControl, { autoAssignStateFromSettings } from './AutoAssignPresetControl';
import LikenessTuningPanel, { type ReviewStatsSnapshot } from './LikenessTuningPanel';
import PreviewPane, { type PreviewPaneHandlers } from './PreviewPane';
import PreviewSheet from './PreviewSheet';
import ResizeHandle from './ResizeHandle';
import SegmentedControl from './ui/SegmentedControl';
import type {
  AiSettings,
  AutoAssignPassOptions,
  AutoAssignProgress,
  AutoAssignProgressPhase,
  AutoAssignPreset,
  ClusterProgress,
  ClusterProgressEvent,
  FaceReviewItem,
  ReviewDeltaEvent,
  ReviewQueueReadyEvent,
  ReviewQueueStats,
  UnifiedReviewQueue,
} from '../shared/types';
import { type AutoAssignValues } from '../shared/autoAssignPresets';
import { DEFAULT_AI_SETTINGS } from '../shared/types';
import { formatProgressCount } from '../shared/progressLabel';
import ProgressTrack from './ui/ProgressTrack';
import { loadLayoutPrefs, PREVIEW_PANEL_MAX_WIDTH, PREVIEW_PANEL_MIN_WIDTH, updateLayoutPrefs } from '../shared/layoutPrefs';
import type { ReviewPreviewSyncContext } from './reviewPreviewContext';
import { arraysEqual, mergeReviewDeltaIntoQueue } from './reviewNavigation';

type ReviewTab = 'faces' | 'tags';
type LoadMode = 'initial' | 'background' | 'hard';

const EXTERNAL_RELOAD_SKIP_MS = 2500;
const BACKGROUND_SYNC_DEBOUNCE_MS = 400;

type ReviewPhotoPreviewHandlers = Omit<PreviewPaneHandlers, 'onNavigate' | 'onClose' | 'onOpenFullscreen'>;

interface Props {
  settings?: AiSettings;
  onSettingsUpdated?: (ai: AiSettings) => void;
  onOpenPhoto?: (
    photoId: string,
    opts?: { highlightFaceIds?: string[]; scopePhotoIds?: string[] },
  ) => void;
  photoPreviewHandlers?: ReviewPhotoPreviewHandlers;
  onQueueUpdated?: (pendingCount: number) => void;
  embedded?: boolean;
  /** Reuse shell-level review stats to avoid a duplicate fetch on mount. */
  initialStats?: ReviewQueueStats;
}

function reviewItemCount(queue: Pick<UnifiedReviewQueue, 'faces' | 'tags'>): number {
  return queue.faces.length + queue.tags.length;
}

function autoAssignProgressLabel(phase: AutoAssignProgressPhase): string {
  switch (phase) {
    case 'scanning':
      return 'Scanning faces…';
    case 'assigning':
      return 'Assigning faces…';
    case 'clustering':
      return 'Clustering faces…';
  }
}

function mergeClusterProgress(
  prev: ClusterProgress | null,
  next: ClusterProgress,
): ClusterProgress {
  if (prev && prev.total === next.total && next.done < prev.done) return prev;
  return next;
}

function mergeFaceItems(
  existing: FaceReviewItem[],
  incoming: FaceReviewItem[],
  removedIds: ReadonlySet<string>,
): FaceReviewItem[] {
  const kept = existing.filter((item) => !removedIds.has(item.id));
  if (incoming.length === 0) return kept;

  const byId = new Map(kept.map((item) => [item.id, item]));
  const order = kept.map((item) => item.id);
  for (const item of incoming) {
    if (removedIds.has(item.id)) continue;
    if (!byId.has(item.id)) order.push(item.id);
    byId.set(item.id, item);
  }
  return order.map((id) => byId.get(id)!);
}

export default function ReviewPanel({
  settings,
  onSettingsUpdated,
  onOpenPhoto,
  photoPreviewHandlers,
  onQueueUpdated,
  embedded = false,
  initialStats,
}: Props) {
  const { layout } = useViewport();
  const compact = isCompactLayout(layout);
  const showResizeHandle = layout === 'desktop';
  const previewResize = useResize({
    initial: useMemo(() => loadLayoutPrefs().previewWidth, []),
    min: PREVIEW_PANEL_MIN_WIDTH,
    max: PREVIEW_PANEL_MAX_WIDTH,
    axis: 'horizontal',
    invert: true,
    onCommit: (previewWidth) => updateLayoutPrefs({ previewWidth }),
  });
  const likenessResize = useResize({
    initial: useMemo(() => loadLayoutPrefs().likenessTuningWidth, []),
    min: 260,
    max: 480,
    axis: 'horizontal',
    invert: true,
    onCommit: (likenessTuningWidth) => updateLayoutPrefs({ likenessTuningWidth }),
  });
  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null);
  const [previewHighlightFaceIds, setPreviewHighlightFaceIds] = useState<string[] | undefined>();
  const [previewNavPhotoIds, setPreviewNavPhotoIds] = useState<string[]>([]);
  const [tab, setTab] = useState<ReviewTab>('faces');
  const [queue, setQueue] = useState<UnifiedReviewQueue | null>(null);
  const { data: people = [] } = usePeopleQuery();
  const { registerHandlers, publish } = useOrchestrationPublish();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [clearError, setClearError] = useState<string | null>(null);
  const [queueBuilding, setQueueBuilding] = useState(false);
  const [clusterProgress, setClusterProgress] = useState<ClusterProgress | null>(null);
  const [faceFilter, setFaceFilter] = useState<FaceReviewFilter>('all');
  const [showTuning, setShowTuning] = useState(false);
  const [tuningBaseline, setTuningBaseline] = useState<ReviewStatsSnapshot | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [autoAssigning, setAutoAssigning] = useState(false);
  const [autoAssignProgress, setAutoAssignProgress] = useState<AutoAssignProgress | null>(null);
  const [autoAssignError, setAutoAssignError] = useState<string | null>(null);
  const [showAutoAssignOptions, setShowAutoAssignOptions] = useState(false);
  const [autoAssignPreset, setAutoAssignPreset] = useState<AutoAssignPreset>(() =>
    autoAssignStateFromSettings({ ...DEFAULT_AI_SETTINGS, ...settings }).preset,
  );
  const [autoAssignValues, setAutoAssignValues] = useState<AutoAssignValues>(() =>
    autoAssignStateFromSettings({ ...DEFAULT_AI_SETTINGS, ...settings }).values,
  );
  const [autoAssignPreview, setAutoAssignPreview] = useState<number | null>(null);
  const [autoAssignPreviewLoading, setAutoAssignPreviewLoading] = useState(false);
  const [autoAssignPreviewError, setAutoAssignPreviewError] = useState<string | null>(null);
  const autoAssignPreviewRequestRef = useRef(0);
  const hasAutoAssignPreviewRef = useRef(false);
  const [clearing, setClearing] = useState(false);
  const skipExternalReloadUntilRef = useRef(0);
  const backgroundSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewPhotoIdRef = useRef<string | null>(null);
  const previewContextRef = useRef<ReviewPreviewSyncContext>(null);
  const removedReviewClusterIdsRef = useRef(new Set<string>());
  const likenessApplyInFlightRef = useRef(false);
  const queueRef = useRef<UnifiedReviewQueue | null>(null);
  const prevTabRef = useRef<ReviewTab>(tab);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  const autoAssignOptions = useMemo<AutoAssignPassOptions>(
    () => ({
      minScore: autoAssignValues.faceAutoAssignMinScore,
      minMargin: autoAssignValues.faceAutoAssignMinMargin,
    }),
    [autoAssignValues.faceAutoAssignMinMargin, autoAssignValues.faceAutoAssignMinScore],
  );

  useEffect(() => {
    const next = autoAssignStateFromSettings({ ...DEFAULT_AI_SETTINGS, ...settings });
    setAutoAssignPreset(next.preset);
    setAutoAssignValues(next.values);
  }, [
    settings?.faceAutoAssignMinMargin,
    settings?.faceAutoAssignMinScore,
    settings?.faceAutoAssignPreset,
  ]);

  useEffect(() => {
    hasAutoAssignPreviewRef.current = autoAssignPreview !== null;
  }, [autoAssignPreview]);

  useEffect(() => {
    if (!showAutoAssignOptions || tab !== 'faces' || settings?.faceTier === 'cloud') {
      return;
    }
    const requestId = ++autoAssignPreviewRequestRef.current;
    const timer = window.setTimeout(() => {
      setAutoAssignPreviewError(null);
      if (!hasAutoAssignPreviewRef.current) {
        setAutoAssignPreviewLoading(true);
      }
      void api
        .previewAutoAssignPass(autoAssignOptions)
        .then((preview) => {
          if (requestId !== autoAssignPreviewRequestRef.current) return;
          setAutoAssignPreview(preview.wouldAssign);
        })
        .catch((err) => {
          if (requestId !== autoAssignPreviewRequestRef.current) return;
          setAutoAssignPreviewError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (requestId === autoAssignPreviewRequestRef.current) {
            setAutoAssignPreviewLoading(false);
          }
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [autoAssignOptions, showAutoAssignOptions, tab, settings?.faceTier]);

  const handleReviewAutoAssignProgress = useCallback((progress: AutoAssignProgress) => {
    setAutoAssignProgress(progress);
    if (progress.phase === 'clustering') {
      setQueueBuilding(true);
    }
  }, []);

  const clearPreview = useCallback(() => {
    previewPhotoIdRef.current = null;
    setPreviewPhotoId(null);
    setPreviewHighlightFaceIds(undefined);
    setPreviewNavPhotoIds([]);
  }, []);

  const openPreview = useCallback(
    (
      photoId: string,
      opts?: { highlightFaceIds?: string[]; scopePhotoIds?: string[] },
    ) => {
      previewPhotoIdRef.current = photoId;
      setPreviewPhotoId(photoId);
      setPreviewHighlightFaceIds(opts?.highlightFaceIds);
      setPreviewNavPhotoIds(opts?.scopePhotoIds?.length ? opts.scopePhotoIds : [photoId]);
    },
    [],
  );

  const syncPreviewToReviewContext = useCallback(
    (context: ReviewPreviewSyncContext) => {
      if (!previewPhotoIdRef.current) return;
      if (!context || context.photoIds.length === 0) {
        clearPreview();
        previewContextRef.current = null;
        return;
      }
      const { photoIds, highlightFaceIds } = context;
      const prev = previewContextRef.current;
      const currentId = previewPhotoIdRef.current;
      const nextPhotoId =
        currentId && photoIds.includes(currentId) ? currentId : photoIds[0];
      const photoIdsChanged = !arraysEqual(prev?.photoIds, photoIds);
      const highlightsChanged = !arraysEqual(prev?.highlightFaceIds, highlightFaceIds);
      const photoChanged = nextPhotoId !== currentId;

      if (!photoIdsChanged && !highlightsChanged && !photoChanged) {
        return;
      }

      previewContextRef.current = { photoIds, highlightFaceIds };
      if (photoChanged) {
        previewPhotoIdRef.current = nextPhotoId;
        setPreviewPhotoId(nextPhotoId);
      }
      if (highlightsChanged) {
        setPreviewHighlightFaceIds(highlightFaceIds);
      }
      if (photoIdsChanged) {
        setPreviewNavPhotoIds(photoIds);
      }
    },
    [clearPreview],
  );

  const previewNavIds =
    previewNavPhotoIds.length > 0
      ? previewNavPhotoIds
      : previewPhotoId
        ? [previewPhotoId]
        : [];
  const { photosById } = usePhotoLookup(previewNavIds);
  const previewPhoto = previewPhotoId ? photosById.get(previewPhotoId) : undefined;
  const previewNavIndex = previewPhotoId ? previewNavIds.indexOf(previewPhotoId) : -1;

  const previewHandlers = useMemo((): PreviewPaneHandlers | undefined => {
    if (!photoPreviewHandlers || !previewPhotoId) return undefined;
    return {
      ...photoPreviewHandlers,
      onNavigate: (photoId) => {
        previewPhotoIdRef.current = photoId;
        setPreviewPhotoId(photoId);
      },
      onOpenFullscreen: () => {
        onOpenPhoto?.(previewPhotoId, {
          highlightFaceIds: previewHighlightFaceIds,
          scopePhotoIds: previewNavPhotoIds.length > 0 ? previewNavPhotoIds : undefined,
        });
      },
      onClose: clearPreview,
    };
  }, [
    photoPreviewHandlers,
    previewPhotoId,
    previewHighlightFaceIds,
    previewNavPhotoIds,
    onOpenPhoto,
    clearPreview,
  ]);

  useEffect(() => {
    const prev = prevTabRef.current;
    prevTabRef.current = tab;
    if (prev === tab) return;
    if (tab === 'tags') {
      setPreviewHighlightFaceIds(undefined);
    }
  }, [tab]);

  const applyReviewDelta = useCallback(
    (delta: ReviewDeltaEvent) => {
      skipExternalReloadUntilRef.current = Date.now() + EXTERNAL_RELOAD_SKIP_MS;
      if (
        delta.removedIds.length > 0 &&
        delta.removedIds.every((id) => removedReviewClusterIdsRef.current.has(id))
      ) {
        return;
      }
      for (const id of delta.removedIds) {
        removedReviewClusterIdsRef.current.add(id);
      }
      let badgeCount = delta.badgeCount;
      setQueue((prev) => {
        const next = mergeReviewDeltaIntoQueue(prev, delta);
        badgeCount = reviewItemCount(next);
        return next;
      });
      onQueueUpdated?.(badgeCount);
      setQueueBuilding(false);
      setClusterProgress(null);
      setLoading(false);
    },
    [onQueueUpdated],
  );

  const applyQueueUpdate = useCallback(
    (next: UnifiedReviewQueue, building: boolean) => {
      setQueue((prev) => {
        if (!prev) return next;
        return {
          ...next,
          faces: mergeFaceItems(prev.faces, next.faces, removedReviewClusterIdsRef.current),
        };
      });
      setQueueBuilding(building);
      onQueueUpdated?.(reviewItemCount(next));
    },
    [onQueueUpdated],
  );

  const load = useCallback(async (mode: LoadMode = 'background') => {
    const hasQueue = queueRef.current !== null;
    const effectiveMode = mode === 'background' && !hasQueue ? 'initial' : mode;

    setLoadError(null);

    if (effectiveMode === 'initial') {
      setLoading(true);
      setQueueBuilding(true);
      removedReviewClusterIdsRef.current.clear();
    } else if (effectiveMode === 'hard') {
      setQueueBuilding(true);
      setClusterProgress(null);
      removedReviewClusterIdsRef.current.clear();
    }

    try {
      const statsPromise =
        effectiveMode === 'initial' && initialStats
          ? Promise.resolve(initialStats)
          : api.getReviewQueueStats();
      const queuePromise = api.getFaceReviewQueue();
      const [stats, reviewQueue] = await Promise.all([statsPromise, queuePromise]);

      if (effectiveMode !== 'background') {
        setQueueBuilding(!stats.queueReady);
      }
      if (
        effectiveMode !== 'background' &&
        stats.facesProcessed !== undefined &&
        stats.facesTotal !== undefined
      ) {
        setClusterProgress((prev) =>
          mergeClusterProgress(prev, {
            phase: 'clustering',
            done: stats.facesProcessed!,
            total: stats.facesTotal!,
            clustersReady: stats.clustersReady ?? 0,
          }),
        );
      }

      applyQueueUpdate(reviewQueue, !!reviewQueue.partial);
      if (!reviewQueue.partial) {
        setClusterProgress(null);
        if (effectiveMode === 'background') {
          setQueueBuilding(false);
        }
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      if (effectiveMode === 'initial') {
        setLoading(false);
      }
    }
  }, [applyQueueUpdate, initialStats]);

  const scheduleBackgroundSync = useCallback(() => {
    if (Date.now() < skipExternalReloadUntilRef.current) return;
    if (backgroundSyncTimerRef.current) clearTimeout(backgroundSyncTimerRef.current);
    backgroundSyncTimerRef.current = setTimeout(() => {
      backgroundSyncTimerRef.current = null;
      if (Date.now() < skipExternalReloadUntilRef.current) return;
      void load('background');
    }, BACKGROUND_SYNC_DEBOUNCE_MS);
  }, [load]);

  const applyTagReviewChange = useCallback(
    (tag: string, affectedPhotoIds?: string[]) => {
      skipExternalReloadUntilRef.current = Date.now() + EXTERNAL_RELOAD_SKIP_MS;
      let badgeCount = 0;
      setQueue((prev) => {
        if (!prev) return prev;
        const tags = prev.tags
          .map((g) => {
            if (g.tag !== tag) return g;
            const photoIds = affectedPhotoIds
              ? g.photoIds.filter((id) => !affectedPhotoIds.includes(id))
              : [];
            return { ...g, photoIds, photoCount: photoIds.length };
          })
          .filter((g) => g.photoCount > 0);
        const pendingTags = tags.reduce((sum, g) => sum + g.photoCount, 0);
        const next: UnifiedReviewQueue = {
          ...prev,
          tags,
          stats: { ...prev.stats, pendingTags },
        };
        badgeCount = reviewItemCount(next);
        return next;
      });
      onQueueUpdated?.(badgeCount);
    },
    [onQueueUpdated],
  );

  const applyReviewQueueReady = useCallback(
    (payload: ReviewQueueReadyEvent) => {
      if (likenessApplyInFlightRef.current) return;

      if (Date.now() < skipExternalReloadUntilRef.current) {
        setQueueBuilding(false);
        setClusterProgress(null);
        setQueue((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            stats: {
              ...prev.stats,
              unassignedFaces: payload.unassignedFaces,
              pendingTags: payload.pendingTags,
              placeholderCount: payload.placeholderCount,
            },
          };
        });
        onQueueUpdated?.(payload.badgeCount);
        return;
      }

      const current = queueRef.current;
      setQueueBuilding(false);
      setClusterProgress(null);

      if (current && current.faces.length > 0) {
        scheduleBackgroundSync();
        return;
      }

      void load('hard');
    },
    [load, onQueueUpdated, scheduleBackgroundSync],
  );

  const handleClusterProgressEvent = useCallback(
    (event: ClusterProgressEvent) => {
      if (likenessApplyInFlightRef.current) return;
      if (Date.now() < skipExternalReloadUntilRef.current) return;
      setClusterProgress((prev) => mergeClusterProgress(prev, event.progress));
      setQueueBuilding(event.partial);
      let badgeCount = 0;
      setQueue((prev) => {
        const base: UnifiedReviewQueue = prev ?? {
          faces: [],
          tags: event.tags,
          stats: {
            unassignedFaces: event.progress.total,
            suggestedMatches: 0,
            pendingTags: event.tags.reduce((sum, g) => sum + g.photoCount, 0),
            placeholderCount: 0,
          },
          partial: event.partial,
        };
        const faces = mergeFaceItems(base.faces, event.items, removedReviewClusterIdsRef.current);
        const suggestedMatches = faces.filter((f) => f.kind === 'suggested_match').length;
        const next: UnifiedReviewQueue = {
          faces,
          tags: event.tags,
          stats: {
            ...base.stats,
            suggestedMatches,
            pendingTags: event.tags.reduce((sum, g) => sum + g.photoCount, 0),
          },
          partial: event.partial,
        };
        badgeCount = reviewItemCount(next);
        return next;
      });
      onQueueUpdated?.(badgeCount);
      setLoading(false);
    },
    [onQueueUpdated],
  );

  useEffect(() => {
    void load('initial');
  }, [load]);

  useEffect(() => {
    return registerHandlers({
      reloadReviewQueue: scheduleBackgroundSync,
      applyReviewDelta,
      applyClusterProgress: handleClusterProgressEvent,
      applyReviewQueueReady,
      handleReviewAutoAssignProgress,
    });
  }, [
    registerHandlers,
    scheduleBackgroundSync,
    applyReviewDelta,
    handleClusterProgressEvent,
    applyReviewQueueReady,
    handleReviewAutoAssignProgress,
  ]);

  useEffect(
    () => () => {
      if (backgroundSyncTimerRef.current) clearTimeout(backgroundSyncTimerRef.current);
    },
    [],
  );

  const handleChanged = () => {
    publish(
      'catalog.peopleMutated',
      { reason: 'review-panel-changed', scope: 'people' },
      'client.peopleMutated',
    );
  };

  const clearPlaceholders = async () => {
    if (!queue?.stats.placeholderCount) return;
    const ok = await confirmAsync({
      message: `Clear ${queue.stats.placeholderCount} auto-created placeholder people? Their faces will become unassigned.`,
      destructive: true,
    });
    if (!ok) return;
    setClearing(true);
    setClearError(null);
    try {
      await api.clearAllPlaceholders();
      handleChanged();
      await load('hard');
    } catch (err) {
      setClearError(err instanceof Error ? err.message : String(err));
    } finally {
      setClearing(false);
    }
  };

  const applySettings = async (patch: Partial<AiSettings>) => {
    skipExternalReloadUntilRef.current = Date.now() + 5000;
    likenessApplyInFlightRef.current = true;
    try {
      const updated = await api.updateAiSettings(patch);
      onSettingsUpdated?.({ ...DEFAULT_AI_SETTINGS, ...updated.ai });
      const reviewQueue = await api.getFaceReviewQueue();
      applyQueueUpdate(reviewQueue, !!reviewQueue.partial);
      setTuningBaseline({
        stats: reviewQueue.stats,
        faceGroups: reviewQueue.faces.length,
      });
      if (!reviewQueue.partial) {
        setClusterProgress(null);
        setQueueBuilding(false);
      }
    } finally {
      likenessApplyInFlightRef.current = false;
    }
  };

  const refreshQueue = useCallback(async () => {
    setRefreshing(true);
    setLoadError(null);
    setQueueBuilding(true);
    setClusterProgress(null);
    removedReviewClusterIdsRef.current.clear();
    skipExternalReloadUntilRef.current = Date.now() + 2000;
    try {
      const reviewQueue = await api.refreshFaceReviewQueue();
      applyQueueUpdate(reviewQueue, !!reviewQueue.partial);
      if (showTuning) {
        setTuningBaseline({
          stats: reviewQueue.stats,
          faceGroups: reviewQueue.faces.length,
        });
      }
      if (!reviewQueue.partial) {
        setClusterProgress(null);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, [applyQueueUpdate, showTuning]);

  const runAutoAssign = useCallback(async () => {
    if (!queue || queue.stats.unassignedFaces === 0) return;
    const previewCount =
      autoAssignPreview ??
      (await api.previewAutoAssignPass(autoAssignOptions).then((p) => p.wouldAssign).catch(() => null));
    const ok = await confirmAsync({
      message: `Auto-assign ${previewCount ?? 'matching'} of ${queue.stats.unassignedFaces} unassigned faces? (min score ${autoAssignValues.faceAutoAssignMinScore.toFixed(2)}, min margin ${autoAssignValues.faceAutoAssignMinMargin.toFixed(2)})`,
    });
    if (!ok) return;

    setAutoAssigning(true);
    setAutoAssignError(null);
    setQueueBuilding(true);
    setClusterProgress(null);
    setAutoAssignProgress({
      phase: 'scanning',
      done: 0,
      total: queue.stats.unassignedFaces,
    });
    removedReviewClusterIdsRef.current.clear();
    skipExternalReloadUntilRef.current = Date.now() + 5000;
    try {
      const result = await api.runAutoAssignPass(autoAssignOptions);
      applyQueueUpdate(result.queue, !!result.queue.partial);
      if (showTuning) {
        setTuningBaseline({
          stats: result.queue.stats,
          faceGroups: result.queue.faces.length,
        });
      }
      if (!result.queue.partial) {
        setClusterProgress(null);
        setQueueBuilding(false);
      }
      publish(
        'catalog.requestSync',
        { reason: 'review-auto-assign-complete', scope: 'review' },
        'client.requestSync',
      );
      publish(
        'catalog.peopleMutated',
        { reason: 'review-auto-assign-complete', scope: 'people' },
        'client.peopleMutated',
      );
      toastSuccess(`Assigned ${result.assigned} of ${result.scanned} unassigned faces`);
      setAutoAssignPreview(result.assigned);
    } catch (err) {
      setAutoAssignError(err instanceof Error ? err.message : String(err));
      setQueueBuilding(false);
      setAutoAssignProgress(null);
    } finally {
      setAutoAssigning(false);
      setAutoAssignProgress(null);
      setLoading(false);
    }
  }, [
    applyQueueUpdate,
    autoAssignValues.faceAutoAssignMinMargin,
    autoAssignValues.faceAutoAssignMinScore,
    autoAssignOptions,
    autoAssignPreview,
    publish,
    queue,
    showTuning,
  ]);

  const openTuning = () => {
    if (queue) {
      setTuningBaseline({
        stats: queue.stats,
        faceGroups: queue.faces.length,
      });
    }
    setShowTuning(true);
  };

  const closeTuning = () => {
    setShowTuning(false);
    void load('hard');
  };

  const pendingTotal = (queue?.faces.length ?? 0) + (queue?.tags.length ?? 0);
  const reviewProgressActive =
    queueBuilding ||
    (autoAssigning && autoAssignProgress != null) ||
    clusterProgress != null;
  const reviewProgressCounts =
    autoAssigning && queueBuilding && clusterProgress
      ? clusterProgress
      : autoAssigning && autoAssignProgress
        ? { done: autoAssignProgress.done, total: autoAssignProgress.total }
        : clusterProgress;
  const reviewProgressLabel =
    autoAssigning && queueBuilding && clusterProgress
      ? 'Clustering faces…'
      : autoAssigning && autoAssignProgress
        ? autoAssignProgressLabel(autoAssignProgress.phase)
        : 'Clustering faces…';
  const progressDeterminate =
    reviewProgressCounts != null &&
    reviewProgressCounts.done > 0 &&
    (reviewProgressCounts.total ?? 0) > 0;
  const progressIndeterminate = reviewProgressActive && !progressDeterminate;

  if (loadError && !queue) {
    return (
      <div className="review-panel">
        <div className="phone-error" role="alert">
          {loadError}
        </div>
        <button type="button" className="button-secondary" onClick={() => void load('initial')}>
          Retry
        </button>
      </div>
    );
  }

  if (loading && !queue) {
    return (
      <div className="review-panel loading">
        Loading review queue…
        {queueBuilding && (
          <p className="review-panel-hint">
            Clustering faces — results will appear as groups are ready.
          </p>
        )}
      </div>
    );
  }

  const aiSettings = { ...DEFAULT_AI_SETTINGS, ...settings };
  const tuningOpen = showTuning && tab === 'faces';
  const likenessTuningPanel = tuningOpen ? (
    <LikenessTuningPanel
      settings={aiSettings}
      savedStats={tuningBaseline}
      onApply={applySettings}
      onClose={closeTuning}
    />
  ) : null;

  return (
    <div
      className={`review-layout${previewPhoto ? ' review-layout--preview-open' : ''}${tuningOpen ? ' review-layout--tuning-open' : ''}${embedded ? ' review-layout--embedded' : ''}`}
    >
      <div className={`review-panel${embedded ? ' review-panel--embedded' : ''}`}>
      {clearError && (
        <div className="phone-error" role="alert">
          {clearError}
        </div>
      )}

      {autoAssignError && (
        <div className="phone-error" role="alert">
          {autoAssignError}
        </div>
      )}

      {queue && queue.stats.placeholderCount > 0 && (
        <div className="review-banner">
          <p>
            Found {queue.stats.placeholderCount} auto-created placeholder people from the old
            workflow.
          </p>
          <button
            type="button"
            className="button-primary"
            disabled={clearing}
            onClick={() => void clearPlaceholders()}
          >
            Clear them to start fresh
          </button>
        </div>
      )}

      <div className="review-header">
        <div className="review-stats">
          {queue && (
            <span>
              {queue.stats.unassignedFaces} unassigned faces · {queue.stats.suggestedMatches}{' '}
              suggested · {queue.stats.pendingTags} pending tag photos
            </span>
          )}
        </div>
        <SegmentedControl
          value={tab}
          options={[
            { value: 'faces' as const, label: `Faces (${queue?.faces.length ?? 0})` },
            { value: 'tags' as const, label: `Tags (${queue?.tags.length ?? 0})` },
          ]}
          onChange={setTab}
          aria-label="Review type"
          className="review-view-toggle"
        />
        <button
          type="button"
          className="button-secondary review-refresh-button"
          disabled={refreshing || (loading && !queue)}
          onClick={() => void refreshQueue()}
        >
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
        {tab === 'faces' && (
          <button
            type="button"
            className={`button-secondary review-refresh-button${showAutoAssignOptions ? ' active' : ''}`}
            disabled={aiSettings.faceTier === 'cloud' || (queue?.stats.unassignedFaces ?? 0) === 0}
            aria-expanded={showAutoAssignOptions}
            onClick={() => setShowAutoAssignOptions((open) => !open)}
          >
            {showAutoAssignOptions ? 'Hide thresholds' : 'Thresholds'}
          </button>
        )}
        {tab === 'faces' && (
          <button
            type="button"
            className="button-secondary review-refresh-button"
            disabled={
              autoAssigning ||
              refreshing ||
              queueBuilding ||
              (loading && !queue) ||
              aiSettings.faceTier === 'cloud' ||
              (queue?.stats.unassignedFaces ?? 0) === 0
            }
            onClick={() => void runAutoAssign()}
          >
            {autoAssigning ? 'Auto-assigning…' : 'Auto-assign'}
          </button>
        )}
        {tab === 'faces' && (
          <button
            type="button"
            className={`button-secondary review-tuning-toggle${showTuning ? ' active' : ''}`}
            aria-expanded={showTuning}
            onClick={() => (showTuning ? closeTuning() : openTuning())}
          >
            {showTuning ? 'Hide likeness' : 'Likeness settings'}
          </button>
        )}
      </div>

      {tab === 'faces' && showAutoAssignOptions && aiSettings.faceTier !== 'cloud' && (
        <div className="review-auto-assign-settings">
          <AutoAssignPresetControl
            preset={autoAssignPreset}
            values={autoAssignValues}
            disabled={autoAssigning}
            useSliders
            onPresetChange={(nextPreset, values) => {
              setAutoAssignPreview(null);
              setAutoAssignPreset(nextPreset);
              setAutoAssignValues(values);
            }}
            onValuesChange={(values) => {
              setAutoAssignPreview(null);
              setAutoAssignPreset('custom');
              setAutoAssignValues(values);
            }}
          />
          <div className="review-auto-assign-preview">
            {autoAssignPreviewError ? (
              <p className="likeness-preview-error">{autoAssignPreviewError}</p>
            ) : autoAssignPreviewLoading && autoAssignPreview === null ? (
              <p>Estimating matches…</p>
            ) : autoAssignPreview !== null ? (
              <p>
                ~{autoAssignPreview} of {queue?.stats.unassignedFaces ?? 0} unassigned faces would
                match
              </p>
            ) : null}
          </div>
        </div>
      )}

      {pendingTotal === 0 && queue && !queueBuilding ? (
        <p className="review-empty">Nothing to review. Run AI analysis first.</p>
      ) : tab === 'faces' ? (
        <>
          <SegmentedControl
            value={faceFilter}
            options={(
              [
                ['all', 'All'],
                ['unassigned', 'Unassigned'],
                ['suggested', 'Suggested'],
                ['uncertain', 'Uncertain'],
              ] as const
            ).map(([value, label]) => ({ value, label }))}
            onChange={setFaceFilter}
            aria-label="Face review filter"
            className="face-review-filters"
          />
          {queue && queue.faces.length > 0 ? (
            <FaceReviewCard
              items={queue.faces}
              people={people}
              filter={faceFilter}
              onAssigned={(reviewDelta, opts) => {
                if (reviewDelta) {
                  applyReviewDelta(reviewDelta);
                } else {
                  scheduleBackgroundSync();
                }
                if (opts?.refreshPeople !== false) {
                  publish(
                    'catalog.peopleMutated',
                    { reason: 'face-assigned', scope: 'people' },
                    'client.peopleMutated',
                  );
                }
              }}
              onOpenPhoto={onOpenPhoto}
              onPreviewPhoto={photoPreviewHandlers ? openPreview : undefined}
              onReviewContextChange={syncPreviewToReviewContext}
            />
          ) : queueBuilding ? (
            <p className="review-panel-hint">Waiting for the first face groups…</p>
          ) : null}
        </>
      ) : (
        queue && (
          <TagReviewCard
            groups={queue.tags}
            onChanged={(tag, affectedPhotoIds) => {
              applyTagReviewChange(tag, affectedPhotoIds);
              publish(
                'catalog.peopleMutated',
                { reason: 'tag-review-changed', scope: 'people' },
                'client.peopleMutated',
              );
            }}
            onOpenPhoto={onOpenPhoto}
            onPreviewPhoto={photoPreviewHandlers ? openPreview : undefined}
            onReviewContextChange={syncPreviewToReviewContext}
          />
        )
      )}

      {reviewProgressActive && (
        <div className="review-cluster-progress-slot" role="status" aria-live="polite">
          <div className="review-cluster-progress">
            <p className="review-cluster-progress-label">
              {progressDeterminate
                ? formatProgressCount(
                    reviewProgressCounts!.done,
                    reviewProgressCounts!.total,
                    reviewProgressLabel,
                  )
                : reviewProgressLabel}
            </p>
            <ProgressTrack
              progress={reviewProgressCounts}
              indeterminate={progressIndeterminate}
            />
          </div>
        </div>
      )}
      </div>

      {tuningOpen &&
        (compact ? (
          <div className="likeness-tuning-sheet" role="dialog" aria-modal="true" aria-label="Likeness settings">
            <button
              type="button"
              className="likeness-tuning-sheet-backdrop"
              aria-label="Close likeness settings"
              onClick={closeTuning}
            />
            <div className="likeness-tuning-sidebar">{likenessTuningPanel}</div>
          </div>
        ) : (
          <div className="likeness-tuning-sidebar" style={{ width: likenessResize.size }}>
            {showResizeHandle && (
              <ResizeHandle
                axis="horizontal"
                edge="start"
                label="Resize likeness settings panel"
                onPointerDown={likenessResize.onPointerDown}
              />
            )}
            {likenessTuningPanel}
          </div>
        ))}

      {compact && previewPhoto && previewHandlers && (
        <PreviewSheet
          photo={previewPhoto}
          index={Math.max(previewNavIndex, 0)}
          total={previewNavIds.length}
          photoIds={previewNavIds}
          highlightFaceIds={previewHighlightFaceIds}
          handlers={previewHandlers}
        />
      )}

      {!compact && previewPhoto && previewHandlers && (
        <div className="preview-pane-wrap" style={{ width: previewResize.size }}>
          {showResizeHandle && (
            <ResizeHandle
              axis="horizontal"
              edge="start"
              label="Resize preview panel"
              onPointerDown={previewResize.onPointerDown}
            />
          )}
          <PreviewPane
            photo={previewPhoto}
            index={Math.max(previewNavIndex, 0)}
            total={previewNavIds.length}
            photoIds={previewNavIds}
            highlightFaceIds={previewHighlightFaceIds}
            handlers={previewHandlers}
          />
        </div>
      )}
    </div>
  );
}
