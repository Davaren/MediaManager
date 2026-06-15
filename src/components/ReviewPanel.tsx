import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import FaceReviewCard, { type FaceReviewFilter } from './FaceReviewCard';
import TagReviewCard from './TagReviewCard';
import LikenessTuningPanel from './LikenessTuningPanel';
import type {
  AiSettings,
  ClusterProgress,
  FaceReviewItem,
  PersonWithStats,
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
  const [people, setPeople] = useState<PersonWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [queueBuilding, setQueueBuilding] = useState(false);
  const [clusterProgress, setClusterProgress] = useState<ClusterProgress | null>(null);
  const [faceFilter, setFaceFilter] = useState<FaceReviewFilter>('all');
  const [showTuning, setShowTuning] = useState(false);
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
      onQueueUpdated?.(next.faces.length + next.tags.length);
    },
    [onQueueUpdated],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setQueueBuilding(true);
    setClusterProgress(null);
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

      void api.listPeople().then(setPeople);

      const reviewQueue = await api.getFaceReviewQueue();
      applyQueueUpdate(reviewQueue, !!reviewQueue.partial);
      if (!reviewQueue.partial) {
        setClusterProgress(null);
      }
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
          onQueueUpdated?.(next.faces.length + next.tags.length);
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
    void api.listPeople().then(setPeople);
    onPhotosChanged?.();
  };

  const clearPlaceholders = async () => {
    if (!queue?.stats.placeholderCount) return;
    const ok = window.confirm(
      `Clear ${queue.stats.placeholderCount} auto-created placeholder people? Their faces will become unassigned.`,
    );
    if (!ok) return;
    setClearing(true);
    try {
      await api.clearAllPlaceholders();
      await handleChanged();
    } finally {
      setClearing(false);
    }
  };

  const applySettings = async (ai: AiSettings) => {
    const updated = await api.updateAiSettings(ai);
    onSettingsUpdated?.({ ...DEFAULT_AI_SETTINGS, ...updated.ai });
    await load();
  };

  const pendingTotal = (queue?.faces.length ?? 0) + (queue?.tags.length ?? 0);
  const progressPct = progressPercent(clusterProgress);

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
        <div className="review-view-toggle" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'faces'}
            className={tab === 'faces' ? 'active' : ''}
            onClick={() => setTab('faces')}
          >
            Faces ({queue?.faces.length ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'tags'}
            className={tab === 'tags' ? 'active' : ''}
            onClick={() => setTab('tags')}
          >
            Tags ({queue?.tags.length ?? 0})
          </button>
        </div>
        {tab === 'faces' && (
          <button
            type="button"
            className="button-secondary review-tuning-toggle"
            onClick={() => setShowTuning((v) => !v)}
          >
            {showTuning ? 'Hide likeness' : 'Likeness settings'}
          </button>
        )}
      </div>

      {showTuning && tab === 'faces' && (
        <LikenessTuningPanel
          settings={aiSettings}
          onApply={(ai) => void applySettings(ai)}
          onPreviewChange={setQueue}
          onClose={() => setShowTuning(false)}
        />
      )}

      {pendingTotal === 0 && queue && !queueBuilding ? (
        <p className="review-empty">Nothing to review. Run AI analysis first.</p>
      ) : tab === 'faces' ? (
        <>
          <div className="face-review-filters">
            {(
              [
                ['all', 'All'],
                ['unassigned', 'Unassigned'],
                ['suggested', 'Suggested matches'],
                ['uncertain', 'Uncertain'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={faceFilter === value ? 'active' : ''}
                onClick={() => setFaceFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
          {queue && queue.faces.length > 0 ? (
            <FaceReviewCard
              items={queue.faces}
              people={people}
              filter={faceFilter}
              onAssigned={() => void handleChanged()}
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
            onChanged={() => void handleChanged()}
            onOpenPhoto={onOpenPhoto}
          />
        )
      )}
    </div>
  );
}
