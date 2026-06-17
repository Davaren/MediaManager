import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useInvalidatePeopleQuery, usePeopleQuery } from '../hooks/useDataQueries';
import { confirmAsync } from '../lib/globalFeedback';
import FaceReviewCard, { type FaceReviewFilter } from './FaceReviewCard';
import TagReviewCard from './TagReviewCard';
import LikenessTuningPanel, { type ReviewStatsSnapshot } from './LikenessTuningPanel';
import SegmentedControl from './ui/SegmentedControl';
import type {
  AiSettings,
  ClusterProgress,
  FaceReviewItem,
  ReviewDeltaEvent,
  UnifiedReviewQueue,
} from '../shared/types';
import { DEFAULT_AI_SETTINGS } from '../shared/types';
import { formatProgressCount, progressPercent } from '../shared/progressLabel';

type ReviewTab = 'faces' | 'tags';

interface Props {
  settings?: AiSettings;
  onSettingsUpdated?: (ai: AiSettings) => void;
  onPhotosChanged?: () => void;
  onOpenPhoto?: (
    photoId: string,
    opts?: { highlightFaceIds?: string[]; scopePhotoIds?: string[] },
  ) => void;
  onQueueUpdated?: (pendingCount: number) => void;
  embedded?: boolean;
}

function reviewItemCount(queue: Pick<UnifiedReviewQueue, 'faces' | 'tags'>): number {
  return queue.faces.length + queue.tags.length;
}

function mergeFaceItems(existing: FaceReviewItem[], incoming: FaceReviewItem[]): FaceReviewItem[] {
  if (incoming.length === 0) return existing;
  const byId = new Map(existing.map((item) => [item.id, item]));
  for (const item of incoming) {
    byId.set(item.id, item);
  }
  return [...byId.values()].sort((a, b) => b.faceIds.length - a.faceIds.length);
}

export default function ReviewPanel({
  settings,
  onSettingsUpdated,
  onPhotosChanged,
  onOpenPhoto,
  onQueueUpdated,
  embedded = false,
}: Props) {
  const [tab, setTab] = useState<ReviewTab>('faces');
  const [queue, setQueue] = useState<UnifiedReviewQueue | null>(null);
  const { data: people = [] } = usePeopleQuery();
  const invalidatePeople = useInvalidatePeopleQuery();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [clearError, setClearError] = useState<string | null>(null);
  const [queueBuilding, setQueueBuilding] = useState(false);
  const [clusterProgress, setClusterProgress] = useState<ClusterProgress | null>(null);
  const [faceFilter, setFaceFilter] = useState<FaceReviewFilter>('all');
  const [showTuning, setShowTuning] = useState(false);
  const [tuningBaseline, setTuningBaseline] = useState<ReviewStatsSnapshot | null>(null);
  const [clearing, setClearing] = useState(false);
  const skipPhotosChangedLoadUntilRef = useRef(0);
  const photosChangedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const applyReviewDelta = useCallback(
    (delta: ReviewDeltaEvent) => {
      skipPhotosChangedLoadUntilRef.current = Date.now() + 600;
      setQueue((prev) => {
        const next: UnifiedReviewQueue = {
          faces: delta.faces,
          tags: prev?.tags ?? [],
          stats: delta.stats,
          partial: false,
        };
        onQueueUpdated?.(delta.badgeCount);
        return next;
      });
      setQueueBuilding(false);
      setClusterProgress(null);
      setLoading(false);
    },
    [onQueueUpdated],
  );

  const applyQueueUpdate = useCallback(
    (next: UnifiedReviewQueue, building: boolean) => {
      setQueue(next);
      setQueueBuilding(building);
      onQueueUpdated?.(reviewItemCount(next));
    },
    [onQueueUpdated],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setQueueBuilding(true);
    setClusterProgress(null);
    setLoadError(null);
    try {
      const stats = await api.getReviewQueueStats();
      setQueueBuilding(!stats.queueReady);
      if (stats.facesProcessed !== undefined && stats.facesTotal !== undefined) {
        setClusterProgress({
          phase: 'clustering',
          done: stats.facesProcessed,
          total: stats.facesTotal,
          clustersReady: stats.clustersReady ?? 0,
        });
      }

      const reviewQueue = await api.getFaceReviewQueue();
      applyQueueUpdate(reviewQueue, !!reviewQueue.partial);
      if (!reviewQueue.partial) {
        setClusterProgress(null);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [applyQueueUpdate]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(
    () =>
      api.onPhotosChanged(() => {
        if (Date.now() < skipPhotosChangedLoadUntilRef.current) return;
        if (photosChangedTimerRef.current) clearTimeout(photosChangedTimerRef.current);
        photosChangedTimerRef.current = setTimeout(() => {
          photosChangedTimerRef.current = null;
          void load();
        }, 400);
      }),
    [load],
  );

  useEffect(
    () => () => {
      if (photosChangedTimerRef.current) clearTimeout(photosChangedTimerRef.current);
    },
    [],
  );

  useEffect(
    () =>
      api.onReviewDelta((delta) => {
        applyReviewDelta(delta);
      }),
    [applyReviewDelta],
  );

  useEffect(
    () =>
      api.onClusterProgress((event) => {
        setClusterProgress(event.progress);
        setQueueBuilding(event.partial);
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
          const faces = mergeFaceItems(base.faces, event.items);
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
          onQueueUpdated?.(reviewItemCount(next));
          return next;
        });
        setLoading(false);
      }),
    [onQueueUpdated],
  );

  useEffect(
    () =>
      api.onReviewQueueReady(() => {
        setQueueBuilding(false);
        setClusterProgress(null);
        void load();
      }),
    [load],
  );

  const handleChanged = () => {
    invalidatePeople();
    onPhotosChanged?.();
  };

  const refreshQueue = useCallback(() => {
    void load();
  }, [load]);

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
      await load();
    } catch (err) {
      setClearError(err instanceof Error ? err.message : String(err));
    } finally {
      setClearing(false);
    }
  };

  const applySettings = async (ai: AiSettings) => {
    const updated = await api.updateAiSettings(ai);
    onSettingsUpdated?.({ ...DEFAULT_AI_SETTINGS, ...updated.ai });
    const reviewQueue = await api.getFaceReviewQueue();
    applyQueueUpdate(reviewQueue, !!reviewQueue.partial);
    setTuningBaseline({
      stats: reviewQueue.stats,
      faceGroups: reviewQueue.faces.length,
    });
    setLoading(false);
    setQueueBuilding(!!reviewQueue.partial);
    if (!reviewQueue.partial) {
      setClusterProgress(null);
    }
  };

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
    void load();
  };

  const pendingTotal = (queue?.faces.length ?? 0) + (queue?.tags.length ?? 0);
  const progressPct = progressPercent(clusterProgress);

  if (loadError && !queue) {
    return (
      <div className="review-panel">
        <div className="phone-error" role="alert">
          {loadError}
        </div>
        <button type="button" className="button-secondary" onClick={() => void load()}>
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

  return (
    <div className={`review-panel${embedded ? ' review-panel--embedded' : ''}`}>
      {queueBuilding && clusterProgress && (
        <div className="review-cluster-progress">
          <p className="review-cluster-progress-label">
            {formatProgressCount(clusterProgress.done, clusterProgress.total, 'Clustering faces…')}
          </p>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      )}

      {clearError && (
        <div className="phone-error" role="alert">
          {clearError}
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
        {tab === 'faces' && (
          <button
            type="button"
            className="button-secondary review-tuning-toggle"
            onClick={() => (showTuning ? closeTuning() : openTuning())}
          >
            {showTuning ? 'Hide likeness' : 'Likeness settings'}
          </button>
        )}
      </div>

      {showTuning && tab === 'faces' && (
        <LikenessTuningPanel
          settings={aiSettings}
          savedStats={tuningBaseline}
          onApply={applySettings}
          onPreviewChange={setQueue}
          onClose={closeTuning}
        />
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
              onAssigned={(reviewDelta) => {
                if (reviewDelta) applyReviewDelta(reviewDelta);
                else refreshQueue();
                handleChanged();
              }}
              onOpenPhoto={onOpenPhoto}
            />
          ) : queueBuilding ? (
            <p className="review-panel-hint">Waiting for the first face groups…</p>
          ) : null}
        </>
      ) : (
        queue && (
          <TagReviewCard
            groups={queue.tags}
            onChanged={() => {
              handleChanged();
              refreshQueue();
            }}
            onOpenPhoto={onOpenPhoto}
          />
        )
      )}
    </div>
  );
}
