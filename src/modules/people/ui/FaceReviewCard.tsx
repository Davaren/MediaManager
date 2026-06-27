import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../api';
import { confirmAsync, toastError } from '../../../lib/globalFeedback';
import FaceThumb from './FaceThumb';
import PersonPicker from './PersonPicker';
import ReviewPhotoStrip from './ReviewPhotoStrip';
import { resolveReviewIndex, shouldDeferAdvanceAfterAssign, type FaceReviewNavSnapshot } from './reviewNavigation';
import { prefetchReviewItemImages } from './reviewImagePrefetch';
import type { FaceReviewItem, PersonWithStats, ReviewDeltaEvent } from '../../../shared/types';
import type { ReviewPreviewSyncContext } from './reviewPreviewContext';
import { LOW_CLUSTER_COHESION_THRESHOLD } from '../../../shared/types';

export type FaceReviewFilter = 'all' | 'unassigned' | 'suggested' | 'uncertain';

export type { FaceReviewNavSnapshot };

interface Props {
  items: FaceReviewItem[];
  people: PersonWithStats[];
  filter: FaceReviewFilter;
  /** Persisted navigation state (survives parent remounts during queue sync). */
  navSnapshot?: FaceReviewNavSnapshot;
  onNavSnapshotChange?: (snapshot: FaceReviewNavSnapshot) => void;
  /** When true, do not emit null review context (keeps preview open during assign). */
  preservePreviewContext?: boolean;
  onAssignInteractionStart?: () => void;
  onAssigned: (reviewDelta?: ReviewDeltaEvent, opts?: { refreshPeople?: boolean }) => void;
  onAssignStarted?: (clusterId: string) => void;
  onOpenPhoto?: (photoId: string, opts?: { highlightFaceIds?: string[]; scopePhotoIds?: string[] }) => void;
  onPreviewPhoto?: (photoId: string, opts?: { highlightFaceIds?: string[]; scopePhotoIds?: string[] }) => void;
  onReviewContextChange?: (context: ReviewPreviewSyncContext) => void;
}

export default function FaceReviewCard({
  items,
  people,
  filter,
  navSnapshot,
  onNavSnapshotChange,
  preservePreviewContext = false,
  onAssignInteractionStart,
  onAssigned,
  onAssignStarted,
  onOpenPhoto,
  onPreviewPhoto,
  onReviewContextChange,
}: Props) {
  const filtered = useMemo(() => {
    switch (filter) {
      case 'unassigned':
        return items.filter((i) => i.kind === 'unassigned');
      case 'suggested':
        return items.filter((i) => i.kind === 'suggested_match');
      case 'uncertain':
        return items.filter(
          (i) => i.topMatches.length > 0 && !i.topMatches[0]?.certain,
        );
      default:
        return items;
    }
  }, [items, filter]);

  const [index, setIndex] = useState(() => navSnapshot?.preferredIndex ?? 0);
  const [saving, setSaving] = useState(false);
  const [pickerPeople, setPickerPeople] = useState(people);
  const advanceAfterAssignIdRef = useRef<string | null>(navSnapshot?.advanceAfterAssignId ?? null);
  const currentIdRef = useRef<string | null>(navSnapshot?.trackedClusterId ?? null);
  const prevFilterRef = useRef(filter);
  const indexRef = useRef(navSnapshot?.preferredIndex ?? 0);

  const queue = filtered;

  const publishNavSnapshot = useCallback(() => {
    onNavSnapshotChange?.({
      trackedClusterId: currentIdRef.current,
      preferredIndex: indexRef.current,
      advanceAfterAssignId: advanceAfterAssignIdRef.current,
    });
  }, [onNavSnapshotChange]);

  const selectIndex = useCallback((nextIndex: number, list: FaceReviewItem[] = queue) => {
    const clamped = Math.max(0, Math.min(nextIndex, Math.max(0, list.length - 1)));
    currentIdRef.current = list[clamped]?.id ?? null;
    indexRef.current = clamped;
    setIndex(clamped);
    publishNavSnapshot();
  }, [queue, publishNavSnapshot]);

  const queueKey = useMemo(() => queue.map((item) => item.id).join('\0'), [queue]);

  useEffect(() => {
    setPickerPeople(people);
  }, [people]);

  useLayoutEffect(() => {
    const filterChanged = prevFilterRef.current !== filter;
    prevFilterRef.current = filter;

    const advanceFromId = advanceAfterAssignIdRef.current;
    if (shouldDeferAdvanceAfterAssign(queue, advanceFromId)) {
      return;
    }
    if (advanceFromId) {
      advanceAfterAssignIdRef.current = null;
    }

    const resolved = resolveReviewIndex(queue, {
      trackedId: currentIdRef.current,
      preferredIndex: indexRef.current,
      advanceFromId,
      filterChanged,
    });

    currentIdRef.current = resolved.trackedId;
    if (resolved.index !== indexRef.current) {
      indexRef.current = resolved.index;
      setIndex(resolved.index);
    }
    publishNavSnapshot();
  }, [queueKey, filter, publishNavSnapshot]);

  const safeIndex =
    queue.length === 0 ? 0 : Math.min(Math.max(0, index), queue.length - 1);
  const current = queue[safeIndex] ?? null;

  useEffect(() => {
    if (!current) return;
    prefetchReviewItemImages(current, 'critical');
    const next = queue[safeIndex + 1];
    if (next) prefetchReviewItemImages(next, 'prefetch');
    const ahead = queue[safeIndex + 2];
    if (ahead) prefetchReviewItemImages(ahead, 'prefetch');
  }, [current, safeIndex, queue]);

  useEffect(() => {
    if (!current) {
      if (!preservePreviewContext) {
        onReviewContextChange?.(null);
      }
      return;
    }
    onReviewContextChange?.({
      photoIds: current.photoIds,
      highlightFaceIds: current.faceIds,
    });
  }, [current, onReviewContextChange, preservePreviewContext]);

  const goFirst = useCallback(() => selectIndex(0), [selectIndex]);
  const goPrev = useCallback(() => selectIndex(safeIndex - 1), [safeIndex, selectIndex]);
  const goNext = useCallback(() => selectIndex(safeIndex + 1), [safeIndex, selectIndex]);
  const goLast = useCallback(
    () => selectIndex(queue.length - 1),
    [queue.length, selectIndex],
  );

  const advanceAfterAssign = (itemId: string) => {
    advanceAfterAssignIdRef.current = itemId;
    publishNavSnapshot();
  };

  const assignToPerson = async (personId: string) => {
    if (!current || saving) return;
    const itemId = current.id;
    advanceAfterAssign(itemId);
    onAssignStarted?.(itemId);
    setSaving(true);
    try {
      const result = await api.assignFacesBatch({ faceIds: current.faceIds, personId });
      onAssigned(result.reviewDelta, { refreshPeople: false });
    } catch (err) {
      advanceAfterAssignIdRef.current = null;
      publishNavSnapshot();
      toastError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const nameAsNew = async (name: string) => {
    if (!current || saving) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    const itemId = current.id;
    advanceAfterAssign(itemId);
    onAssignStarted?.(itemId);
    setSaving(true);
    try {
      const result = await api.assignFacesBatch({
        faceIds: current.faceIds,
        createPersonName: trimmed,
      });
      onAssigned(result.reviewDelta);
    } catch (err) {
      advanceAfterAssignIdRef.current = null;
      publishNavSnapshot();
      toastError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const removeFaceFromGroup = async (faceId: string) => {
    if (!current || saving) return;
    const itemId = current.id;
    setSaving(true);
    try {
      if (current.faceIds.length <= 1) {
        advanceAfterAssign(itemId);
        onAssignStarted?.(itemId);
        const result = await api.deleteFace(faceId);
        onAssigned(result.reviewDelta, { refreshPeople: false });
      } else {
        const result = await api.excludeFacesFromReviewCluster({ faceIds: [faceId] });
        onAssigned(result.reviewDelta);
      }
    } catch (err) {
      advanceAfterAssignIdRef.current = null;
      publishNavSnapshot();
      toastError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const skipFaces = async (faceIds: string[]) => {
    if (!current || saving || faceIds.length === 0) return;
    const itemId = current.id;
    advanceAfterAssign(itemId);
    onAssignStarted?.(itemId);
    setSaving(true);
    try {
      const result = await api.skipFacesFromReview({ faceIds });
      onAssigned(result.reviewDelta, { refreshPeople: false });
    } catch (err) {
      advanceAfterAssignIdRef.current = null;
      publishNavSnapshot();
      toastError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const skipCluster = () => void skipFaces(current?.faceIds ?? []);
  const skipSingleFace = (faceId: string) => void skipFaces([faceId]);

  const removeClusterTags = async () => {
    if (!current || saving) return;
    const count = current.faceIds.length;
    if (
      count > 1 &&
      !(await confirmAsync({
        message: `Remove ${count} face detections? These are not people — detections will be deleted.`,
        destructive: true,
      }))
    ) {
      return;
    }
    const itemId = current.id;
    advanceAfterAssign(itemId);
    onAssignStarted?.(itemId);
    setSaving(true);
    try {
      const result = await api.deleteFacesBatch({ faceIds: current.faceIds });
      onAssigned(result.reviewDelta, { refreshPeople: false });
    } catch (err) {
      advanceAfterAssignIdRef.current = null;
      publishNavSnapshot();
      toastError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowRight' || e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'Home') {
        e.preventDefault();
        goFirst();
      } else if (e.key === 'End') {
        e.preventDefault();
        goLast();
      } else if (e.key === 'Enter' && current.topMatches[0]?.certain) {
        e.preventDefault();
        void assignToPerson(current.topMatches[0].personId);
      } else if (e.key === 'u' || e.key === 'U') {
        e.preventDefault();
        skipCluster();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [current, goFirst, goPrev, goNext, goLast]);

  if (queue.length === 0) {
    return (
      <div className="face-review-card face-review-done">
        <p>All caught up — no faces to review in this filter.</p>
      </div>
    );
  }

  if (!current) {
    return (
      <div className="face-review-card face-review-done">
        <p>Review complete for this session.</p>
      </div>
    );
  }

  const progress = ((safeIndex + 1) / queue.length) * 100;
  const topMatch = current.topMatches[0];
  const thumbFaceIds =
    current.sampleFaceIds.length > 0 ? current.sampleFaceIds : current.faceIds;
  const photoOpts = {
    highlightFaceIds: current.faceIds,
    scopePhotoIds: current.photoIds,
  };
  const openPhoto = (photoId: string) => onOpenPhoto?.(photoId, photoOpts);
  const previewPhoto = (photoId: string) => onPreviewPhoto?.(photoId, photoOpts);

  return (
    <div className="face-review-card">
      <div className="face-review-progress-wrap">
        <div className="face-review-progress-header">
          <span className="face-review-progress-label">
            {safeIndex + 1} of {queue.length}
          </span>
          <span
            className={`face-review-kind-badge${
              current.kind === 'suggested_match' ? ' face-review-kind-badge--suggested' : ''
            }`}
          >
            {current.kind === 'suggested_match' ? 'Suggested match' : 'Unassigned'}
          </span>
        </div>
        <div
          className="face-review-progress"
          role="progressbar"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="face-review-progress-bar" style={{ width: `${progress}%` }} />
        </div>
      </div>

      <div className="face-review-card-body">
        <div className="face-review-source">
          <h4 className="review-section-label">Source photos</h4>
          <ReviewPhotoStrip
            photoIds={current.photoIds}
            highlightFaceIds={current.faceIds}
            loadPriority="critical"
            onOpenPhoto={openPhoto}
            onPreviewPhoto={previewPhoto}
          />
        </div>
        <div className="face-review-faces">
          <h4 className="review-section-label">Face samples</h4>
          <div className="face-review-thumbs">
            {thumbFaceIds.map((id) => (
              <FaceThumb
                key={id}
                faceId={id}
                fallback="?"
                size="lg"
                loadPriority="critical"
                removeLabel={
                  current.faceIds.length > 1
                    ? 'Remove from this group'
                    : 'Remove erroneous face'
                }
                onRemove={() => void removeFaceFromGroup(id)}
                onSkipUnknown={() => skipSingleFace(id)}
                skipUnknownLabel="Leave unknown"
              />
            ))}
          </div>
          <p className="face-review-meta">
            {current.faceIds.length} face{current.faceIds.length === 1 ? '' : 's'} in{' '}
            {current.photoIds.length} photo{current.photoIds.length === 1 ? '' : 's'}
            {current.clusterCohesion !== undefined &&
            current.faceIds.length > 1 &&
            current.clusterCohesion < LOW_CLUSTER_COHESION_THRESHOLD
              ? ' · mixed cluster — suggestions may be unreliable'
              : ''}
          </p>
        </div>
      </div>

      <div className="face-review-nav">
        <button
          type="button"
          className="face-review-nav-btn"
          disabled={saving || safeIndex === 0}
          onClick={goFirst}
          aria-label="First"
          title="First (Home)"
        >
          «
        </button>
        <button
          type="button"
          className="face-review-nav-btn"
          disabled={saving || safeIndex === 0}
          onClick={goPrev}
          aria-label="Previous"
          title="Previous (← or P)"
        >
          ‹
        </button>
        <span className="face-review-nav-position">
          {safeIndex + 1} / {queue.length}
        </span>
        <button
          type="button"
          className="face-review-nav-btn"
          disabled={saving || safeIndex >= queue.length - 1}
          onClick={goNext}
          aria-label="Next"
          title="Next (→ or N)"
        >
          ›
        </button>
        <button
          type="button"
          className="face-review-nav-btn"
          disabled={saving || safeIndex >= queue.length - 1}
          onClick={goLast}
          aria-label="Last"
          title="Last (End)"
        >
          »
        </button>
      </div>

      <div className="face-review-assign-panel">
        {topMatch?.certain && (
          <div className="face-review-quick-confirm">
            <button
              type="button"
              className="button-primary face-review-confirm-btn"
              disabled={saving}
              onClick={() => void assignToPerson(topMatch.personId)}
            >
              Confirm {topMatch.personName}
              <span className="face-review-confirm-score">
                {Math.round(topMatch.score * 100)}%
              </span>
            </button>
          </div>
        )}

        <PersonPicker
          resetKey={current.id}
          people={pickerPeople.filter((p) => !p.isPlaceholder)}
          suggestedId={topMatch?.personId}
          initialQuery=""
          autoFocus={!topMatch?.certain}
          disabled={saving}
          onInteractionStart={onAssignInteractionStart}
          onSelect={(person) => void assignToPerson(person.id)}
          onCreateNew={(name) => void nameAsNew(name)}
        />

        <div className="face-review-secondary-actions">
          <button
            type="button"
            className="button-secondary face-review-skip-btn"
            disabled={saving}
            onClick={skipCluster}
          >
            Leave unknown
          </button>
          <button
            type="button"
            className="button-secondary face-review-remove-tags-btn"
            disabled={saving}
            onClick={() => void removeClusterTags()}
          >
            Remove tags
          </button>
        </div>

        {current.topMatches.length > 0 && (
          <div className="face-review-matches">
            <span className="review-section-label">Other matches</span>
            <div className="face-review-match-chips">
              {current.topMatches.map((m, i) => (
                <button
                  key={m.personId}
                  type="button"
                  className={`tag-chip tag-chip--suggested${m.certain ? '' : ' tag-chip--uncertain'}`}
                  disabled={saving}
                  onClick={() => void assignToPerson(m.personId)}
                >
                  {m.personName} {Math.round(m.score * 100)}%
                  {i === 0 && m.margin !== undefined ? ` (+${Math.round(m.margin * 100)}%)` : ''}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <p className="face-review-hint">
        Click ? to leave a face unknown, × to remove from group
        {current.faceIds.length > 1 ? '' : ' (deletes the face detection)'}
        . Use arrow keys or N/P to move, U to leave cluster unknown, Remove tags to delete all
        detections in the cluster
        {topMatch?.certain ? ', Enter to confirm top match' : ''}
      </p>
    </div>
  );
}
