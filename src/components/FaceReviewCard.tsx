import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import FaceThumb from './FaceThumb';
import PersonPicker from './PersonPicker';
import ReviewPhotoStrip from './ReviewPhotoStrip';
import type { FaceReviewItem, PersonWithStats } from '../shared/types';
import { LOW_CLUSTER_COHESION_THRESHOLD } from '../shared/types';

export type FaceReviewFilter = 'all' | 'unassigned' | 'suggested' | 'uncertain';

interface Props {
  items: FaceReviewItem[];
  people: PersonWithStats[];
  filter: FaceReviewFilter;
  onAssigned: () => void;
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
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  const [nameInput, setNameInput] = useState('');
  const [showPicker, setShowPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pickerPeople, setPickerPeople] = useState(people);

  const queue = useMemo(
    () => filtered.filter((item) => !skipped.has(item.id)),
    [filtered, skipped],
  );

  useEffect(() => {
    setIndex((i) => Math.min(i, Math.max(0, queue.length - 1)));
  }, [queue.length]);

  useEffect(() => {
    setPickerPeople(people);
  }, [people]);

  const current = queue[index] ?? null;

  useEffect(() => {
    if (!current) return;
    setNameInput(current.topMatches[0]?.personName ?? '');
    setShowPicker(false);
  }, [current?.id]);

  const advance = useCallback(() => {
    setIndex((i) => Math.min(i + 1, Math.max(0, queue.length - 1)));
  }, [queue.length]);

  const skip = useCallback(() => {
    if (!current) return;
    setSkipped((prev) => new Set(prev).add(current.id));
    advance();
  }, [current, advance]);

  const assignToPerson = async (personId: string) => {
    if (!current) return;
    setSaving(true);
    try {
      await api.assignFacesBatch({ faceIds: current.faceIds, personId });
      onAssigned();
    } finally {
      setSaving(false);
    }
  };

  const nameAsNew = async () => {
    if (!current) return;
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await api.assignFacesBatch({ faceIds: current.faceIds, createPersonName: trimmed });
      onAssigned();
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
      } else {
        await api.excludeFacesFromReviewCluster({ faceIds: [faceId] });
      }
      onAssigned();
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
      if (showPicker) return;
      if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        skip();
      } else if (e.key === 'Enter' && current.topMatches[0]?.certain) {
        e.preventDefault();
        void assignToPerson(current.topMatches[0].personId);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [current, showPicker, skip]);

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

  return (
    <div className="face-review-card">
      <div className="face-review-progress-wrap">
        <span className="face-review-progress-label">
          {index + 1} / {queue.length}
          {current.kind === 'suggested_match' ? ' · suggested match' : ' · unassigned'}
        </span>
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

      {current.topMatches.length > 0 && (
        <div className="face-review-matches">
          <span className="review-section-label">Suggested:</span>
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
      )}

      <div className="face-review-actions">
        {topMatch?.certain && (
          <button
            type="button"
            className="button-primary"
            disabled={saving}
            onClick={() => void assignToPerson(topMatch.personId)}
          >
            Confirm {topMatch.personName}
          </button>
        )}
        <button
          type="button"
          className="button-secondary"
          disabled={saving}
          onClick={() => {
            setShowPicker((v) => {
              const next = !v;
              if (next) void api.listPeople().then(setPickerPeople);
              return next;
            });
          }}
        >
          Assign to someone…
        </button>
        <button type="button" className="button-secondary" disabled={saving} onClick={skip}>
          Skip
        </button>
      </div>

      {showPicker && (
        <PersonPicker
          people={pickerPeople.filter((p) => !p.isPlaceholder)}
          suggestedId={topMatch?.personId}
          autoFocus
          onSelect={(person) => void assignToPerson(person.id)}
        />
      )}

      <div className="face-review-new">
        <label>Name as new person</label>
        <input
          type="text"
          value={nameInput}
          placeholder="Person name"
          disabled={saving}
          onChange={(e) => setNameInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void nameAsNew();
          }}
        />
        <button
          type="button"
          className="button-primary"
          disabled={saving || !nameInput.trim()}
          onClick={() => void nameAsNew()}
        >
          Save name
        </button>
      </div>

      <p className="face-review-hint">
        Click × on a face to remove it from this group
        {current.faceIds.length > 1 ? '' : ' (deletes the face detection)'}
        . Press S to skip{topMatch?.certain ? ', Enter to confirm top match' : ''}
      </p>
    </div>
  );
}
