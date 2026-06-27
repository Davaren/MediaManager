import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../../api';
import { faceCropLoader } from '../../../media/faceCropLoader';
import FaceThumb from './FaceThumb';
import PersonPicker from './PersonPicker';
import type { PersonMatchCandidate, PersonWithStats } from '../../../shared/types';

export interface FaceAssignDialogProps {
  faceIds: string[];
  representativeFaceId?: string;
  sampleFaceIds?: string[];
  faceCount?: number;
  photoCount?: number;
  suggestedPersonId?: string;
  suggestedPersonName?: string;
  matchScore?: number;
  initialName?: string;
  currentPersonId?: string;
  reviewSkipped?: boolean;
  people: PersonWithStats[];
  initialTopMatches?: PersonMatchCandidate[];
  matchesPrefetchLoading?: boolean;
  showSkip?: boolean;
  onAssigned: () => void;
  onClose: () => void;
  onSkip?: () => void;
}

export default function FaceAssignDialog({
  faceIds,
  representativeFaceId,
  sampleFaceIds,
  faceCount,
  photoCount,
  suggestedPersonId: suggestedPersonIdProp,
  suggestedPersonName: suggestedPersonNameProp,
  matchScore: matchScoreProp,
  initialName = '',
  currentPersonId,
  reviewSkipped,
  people,
  initialTopMatches,
  matchesPrefetchLoading = false,
  showSkip,
  onAssigned,
  onClose,
  onSkip,
}: FaceAssignDialogProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [peopleList, setPeopleList] = useState(people);
  const [topMatches, setTopMatches] = useState<PersonMatchCandidate[]>(initialTopMatches ?? []);
  const [matchesLoading, setMatchesLoading] = useState(
    Boolean(matchesPrefetchLoading) ||
      (!currentPersonId &&
        faceIds.length === 1 &&
        initialTopMatches === undefined &&
        suggestedPersonIdProp === undefined),
  );

  useEffect(() => {
    setPeopleList(people);
  }, [people]);

  useEffect(() => {
    if (initialTopMatches !== undefined) {
      setTopMatches(initialTopMatches);
      setMatchesLoading(false);
      return;
    }
    if (matchesPrefetchLoading) {
      setMatchesLoading(true);
    }
  }, [initialTopMatches, matchesPrefetchLoading]);

  useEffect(() => {
    if (currentPersonId || faceIds.length !== 1) {
      setTopMatches([]);
      setMatchesLoading(false);
      return;
    }
    if (
      initialTopMatches !== undefined ||
      matchesPrefetchLoading ||
      suggestedPersonIdProp !== undefined
    ) {
      return;
    }
    let cancelled = false;
    setMatchesLoading(true);
    void api
      .getFaceMatchSuggestions(faceIds[0])
      .then((matches) => {
        if (!cancelled) {
          setTopMatches(matches);
          setMatchesLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTopMatches([]);
          setMatchesLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currentPersonId, faceIds, initialTopMatches, matchesPrefetchLoading, suggestedPersonIdProp]);

  const currentPerson = currentPersonId ? peopleList.find((p) => p.id === currentPersonId) : undefined;
  const thumbs = useMemo(
    () =>
      sampleFaceIds?.length
        ? sampleFaceIds
        : representativeFaceId
          ? [representativeFaceId]
          : faceIds.slice(0, 5),
    [sampleFaceIds, representativeFaceId, faceIds],
  );

  useEffect(() => {
    for (const id of thumbs) {
      void faceCropLoader.request(id, 'critical').catch(() => undefined);
    }
  }, [thumbs]);

  const countLabel =
    faceCount != null && photoCount != null
      ? `${faceCount} face${faceCount === 1 ? '' : 's'} in ${photoCount} photo${photoCount === 1 ? '' : 's'}`
      : faceIds.length === 1
        ? '1 face on this photo'
        : `${faceIds.length} faces`;

  const bestMatch = topMatches[0];
  const suggestedPersonId = suggestedPersonIdProp ?? bestMatch?.personId;
  const suggestedPersonName = suggestedPersonNameProp ?? bestMatch?.personName;
  const matchScore = matchScoreProp ?? bestMatch?.score;
  const pickerInitialQuery = currentPerson?.name ?? initialName;
  const matchesReady =
    Boolean(currentPersonId) ||
    faceIds.length !== 1 ||
    suggestedPersonIdProp !== undefined ||
    !matchesLoading;
  const pickerAutoFocus = matchesReady && !suggestedPersonId;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const runAssign = async (fn: () => Promise<void>) => {
    setSaving(true);
    setError(null);
    try {
      await fn();
      onAssigned();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const assignToPerson = (personId: string) =>
    runAssign(async () => {
      if (faceIds.length === 1) {
        await api.assignFace(faceIds[0], { personId });
      } else {
        await api.assignFacesBatch({ faceIds, personId });
      }
    });

  const assignNewPerson = (name: string) =>
    runAssign(async () => {
      const trimmed = name.trim();
      if (!trimmed) return;
      if (faceIds.length === 1) {
        await api.assignFace(faceIds[0], { createPersonName: trimmed });
      } else {
        await api.assignFacesBatch({ faceIds, createPersonName: trimmed });
      }
    });

  const renamePerson = (name: string) => {
    if (!currentPersonId) return;
    const trimmed = name.trim();
    if (!trimmed || trimmed === currentPerson?.name) {
      onClose();
      return;
    }
    return runAssign(async () => {
      await api.updatePerson(currentPersonId, { name: trimmed });
    });
  };

  const clearAssignment = () =>
    runAssign(async () => {
      if (faceIds.length === 1) {
        await api.assignFace(faceIds[0], { personId: null });
      } else {
        await api.assignFacesBatch({ faceIds, personId: null });
      }
    });

  const returnToReview = () =>
    runAssign(async () => {
      await api.includeFacesInReview({ faceIds });
    });

  return createPortal(
    <div
      className="editor-dialog-backdrop"
      onClick={onClose}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="editor-dialog face-assign-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="face-assign-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="face-assign-title">Assign face{faceIds.length === 1 ? '' : 's'}</h3>
        <p className="face-assign-context">{countLabel}</p>

        {reviewSkipped && !currentPersonId && (
          <p className="face-assign-skipped-notice">Skipped from review</p>
        )}

        <div className="face-assign-thumbs">
          {thumbs.map((id) => (
            <FaceThumb key={id} faceId={id} fallback="?" size="lg" loadPriority="critical" />
          ))}
        </div>

        {matchesLoading && !currentPersonId && faceIds.length === 1 && (
          <p className="face-assign-context">Finding matches…</p>
        )}

        {suggestedPersonId && suggestedPersonName && !currentPersonId && (
          <div className="face-assign-suggestion">
            <div className="face-assign-suggestion-copy">
              <span className="face-assign-suggestion-label">Best match</span>
              <strong>{suggestedPersonName}</strong>
              {matchScore != null && (
                <span className="face-assign-suggestion-score">
                  {Math.round(matchScore * 100)}% confidence
                </span>
              )}
            </div>
            <button
              type="button"
              className="button-primary"
              disabled={saving}
              onClick={() => void assignToPerson(suggestedPersonId)}
            >
              Confirm
            </button>
          </div>
        )}

        <div className="face-assign-field">
          <PersonPicker
            resetKey={faceIds[0]}
            people={peopleList.filter((p) => !p.isPlaceholder)}
            suggestedId={suggestedPersonId}
            selectedId={currentPersonId}
            initialQuery={pickerInitialQuery}
            renameFromName={currentPerson?.name}
            autoFocus={pickerAutoFocus}
            disabled={saving}
            label={currentPersonId ? 'Person' : 'Assign to'}
            onSelect={(person) => void assignToPerson(person.id)}
            onCreateNew={(name) => void assignNewPerson(name)}
            onRename={currentPersonId ? (name) => void renamePerson(name) : undefined}
          />
        </div>

        {topMatches.length > 0 && !currentPersonId && (
          <div className="face-review-matches">
            <span className="review-section-label">Other matches</span>
            <div className="face-review-match-chips">
              {topMatches.map((m, i) => (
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

        {error && <p className="face-assign-error">{error}</p>}

        <div className="editor-dialog-actions face-assign-footer">
          {showSkip && onSkip && (
            <button type="button" className="button-secondary" disabled={saving} onClick={onSkip}>
              Skip
            </button>
          )}
          {reviewSkipped && !currentPersonId && (
            <button
              type="button"
              className="button-secondary"
              disabled={saving}
              onClick={() => void returnToReview()}
            >
              Return to review
            </button>
          )}
          {currentPersonId && (
            <button
              type="button"
              className="button-secondary"
              disabled={saving}
              onClick={() => void clearAssignment()}
            >
              Clear assignment
            </button>
          )}
          <button type="button" className="button-secondary" disabled={saving} onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
