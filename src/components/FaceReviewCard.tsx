import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { toastError } from '../lib/globalFeedback';
import FaceThumb from './FaceThumb';
import PersonPicker from './PersonPicker';
import ReviewPhotoStrip from './ReviewPhotoStrip';
import type { FaceReviewItem, PersonWithStats, ReviewDeltaEvent } from '../shared/types';
import { LOW_CLUSTER_COHESION_THRESHOLD } from '../shared/types';

export type FaceReviewFilter = 'all' | 'unassigned' | 'suggested' | 'uncertain';

interface Props {
  items: FaceReviewItem[];
  people: PersonWithStats[];
  filter: FaceReviewFilter;
  onAssigned: (reviewDelta?: ReviewDeltaEvent) => void;
  onOpenPhoto?: (photoId: string, opts?: { highlightFaceIds?: string[]; scopePhotoIds?: string[] }) => void;
}

export default function FaceReviewCard({
  items,
  people,
  filter,
  onAssigned,
  onOpenPhoto,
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

  const [index, setIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [pickerPeople, setPickerPeople] = useState(people);
  const advanceAfterAssignIdRef = useRef<string | null>(null);

  const queue = filtered;

  useEffect(() => {
    setIndex((i) => Math.min(i, Math.max(0, queue.length - 1)));
  }, [queue.length]);

  useEffect(() => {
    setPickerPeople(people);
  }, [people]);

  useEffect(() => {
    const assignedId = advanceAfterAssignIdRef.current;
    if (!assignedId) return;
    advanceAfterAssignIdRef.current = null;

    const assignedIdx = filtered.findIndex((item) => item.id === assignedId);
    setIndex((i) => {
      if (assignedIdx >= 0) {
        return Math.min(assignedIdx + 1, Math.max(0, filtered.length - 1));
      }
      return Math.min(i, Math.max(0, filtered.length - 1));
    });
  }, [filtered]);

  const current = queue[index] ?? null;

  const goFirst = useCallback(() => setIndex(0), []);
  const goPrev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);
  const goNext = useCallback(
    () => setIndex((i) => Math.min(queue.length - 1, i + 1)),
    [queue.length],
  );
  const goLast = useCallback(
    () => setIndex(Math.max(0, queue.length - 1)),
    [queue.length],
  );

  const advanceAfterAssign = (itemId: string) => {
    advanceAfterAssignIdRef.current = itemId;
  };

  const assignToPerson = async (personId: string) => {
    if (!current || saving) return;
    const itemId = current.id;
    setSaving(true);
    try {
      const result = await api.assignFacesBatch({ faceIds: current.faceIds, personId });
      advanceAfterAssign(itemId);
      onAssigned(result.reviewDelta);
      if (!result.reviewDelta) {
        setIndex((i) => Math.min(i + 1, Math.max(0, queue.length - 1)));
      }
    } catch (err) {
      advanceAfterAssignIdRef.current = null;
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
    setSaving(true);
    try {
      const result = await api.assignFacesBatch({
        faceIds: current.faceIds,
        createPersonName: trimmed,
      });
      advanceAfterAssign(itemId);
      onAssigned(result.reviewDelta);
      if (!result.reviewDelta) {
        setIndex((i) => Math.min(i + 1, Math.max(0, queue.length - 1)));
      }
    } catch (err) {
      advanceAfterAssignIdRef.current = null;
      toastError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const removeFaceFromGroup = async (faceId: string) => {
    if (!current || saving) return;
    setSaving(true);
    try {
      if (current.faceIds.length <= 1) {
        await api.deleteFace(faceId);
        onAssigned();
      } else {
        const result = await api.excludeFacesFromReviewCluster({ faceIds: [faceId] });
        onAssigned(result.reviewDelta);
      }
    } catch (err) {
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

  const progress = ((index + 1) / queue.length) * 100;
  const topMatch = current.topMatches[0];
  const thumbFaceIds =
    current.sampleFaceIds.length > 0 ? current.sampleFaceIds : current.faceIds;
  const openPhoto = (photoId: string) =>
    onOpenPhoto?.(photoId, {
      highlightFaceIds: current.faceIds,
      scopePhotoIds: current.photoIds,
    });
  const pickerInitialQuery = topMatch?.personName ?? '';

  return (
    <div className="face-review-card">
      <div className="face-review-progress-wrap">
        <div className="face-review-progress-header">
          <span className="face-review-progress-label">
            {index + 1} of {queue.length}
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
            onOpenPhoto={openPhoto}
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
                removeLabel={
                  current.faceIds.length > 1
                    ? 'Remove from this group'
                    : 'Remove erroneous face'
                }
                onRemove={() => void removeFaceFromGroup(id)}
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
          key={current.id}
          people={pickerPeople.filter((p) => !p.isPlaceholder)}
          suggestedId={topMatch?.personId}
          initialQuery={pickerInitialQuery}
          autoFocus={!topMatch?.certain}
          disabled={saving}
          onSelect={(person) => void assignToPerson(person.id)}
          onCreateNew={(name) => void nameAsNew(name)}
        />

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

      <div className="face-review-nav">
        <button
          type="button"
          className="face-review-nav-btn"
          disabled={saving || index === 0}
          onClick={goFirst}
          aria-label="First"
          title="First (Home)"
        >
          «
        </button>
        <button
          type="button"
          className="face-review-nav-btn"
          disabled={saving || index === 0}
          onClick={goPrev}
          aria-label="Previous"
          title="Previous (← or P)"
        >
          ‹
        </button>
        <span className="face-review-nav-position">
          {index + 1} / {queue.length}
        </span>
        <button
          type="button"
          className="face-review-nav-btn"
          disabled={saving || index >= queue.length - 1}
          onClick={goNext}
          aria-label="Next"
          title="Next (→ or N)"
        >
          ›
        </button>
        <button
          type="button"
          className="face-review-nav-btn"
          disabled={saving || index >= queue.length - 1}
          onClick={goLast}
          aria-label="Last"
          title="Last (End)"
        >
          »
        </button>
      </div>

      <p className="face-review-hint">
        Click × on a face to remove it from this group
        {current.faceIds.length > 1 ? '' : ' (deletes the face detection)'}
        . Use arrow keys or N/P to move between items
        {topMatch?.certain ? ', Enter to confirm top match' : ''}
      </p>
    </div>
  );
}
