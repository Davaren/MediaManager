import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import FaceThumb from './FaceThumb';
import PersonPicker from './PersonPicker';
import type { PersonWithStats } from '../shared/types';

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
  people: PersonWithStats[];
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
  suggestedPersonId,
  suggestedPersonName,
  matchScore,
  initialName = '',
  currentPersonId,
  people,
  showSkip,
  onAssigned,
  onClose,
  onSkip,
}: FaceAssignDialogProps) {
  const [nameInput, setNameInput] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [peopleList, setPeopleList] = useState(people);

  useEffect(() => {
    setPeopleList(people);
  }, [people]);

  useEffect(() => {
    let cancelled = false;
    void api.listPeople().then((loaded) => {
      if (!cancelled) setPeopleList(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const currentPerson = currentPersonId ? peopleList.find((p) => p.id === currentPersonId) : undefined;
  const thumbs = sampleFaceIds?.length
    ? sampleFaceIds
  : representativeFaceId
      ? [representativeFaceId]
      : faceIds.slice(0, 5);

  const countLabel =
    faceCount != null && photoCount != null
      ? `${faceCount} face${faceCount === 1 ? '' : 's'} in ${photoCount} photo${photoCount === 1 ? '' : 's'}`
      : faceIds.length === 1
        ? '1 face on this photo'
        : `${faceIds.length} faces`;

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

  const handleSaveName = () => {
    if (currentPersonId) {
      void renamePerson(nameInput);
    } else {
      void assignNewPerson(nameInput);
    }
  };

  const handleSplitToNew = () => {
    void assignNewPerson(nameInput);
  };

  const nameChanged =
    currentPersonId && nameInput.trim() && nameInput.trim() !== currentPerson?.name;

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

        <div className="face-assign-thumbs">
          {thumbs.map((id) => (
            <FaceThumb key={id} faceId={id} fallback="?" size="lg" />
          ))}
        </div>

        {suggestedPersonId && suggestedPersonName && !currentPersonId && (
          <div className="face-assign-suggestion">
            <span>
              Looks like <strong>{suggestedPersonName}</strong>
              {matchScore != null ? ` (${Math.round(matchScore * 100)}%)` : ''}
            </span>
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

        {!showPicker ? (
          <button
            type="button"
            className="button-secondary face-assign-picker-toggle"
            disabled={saving}
            onClick={() => setShowPicker(true)}
          >
            Assign to someone…
          </button>
        ) : (
          <PersonPicker
            people={peopleList}
            suggestedId={suggestedPersonId}
            selectedId={currentPersonId}
            autoFocus
            onSelect={(person) => void assignToPerson(person.id)}
          />
        )}

        <div className="face-assign-new">
          <label className="face-assign-new-label">
            {currentPersonId ? 'Rename person' : 'Or create new person'}
          </label>
          <input
            type="text"
            value={nameInput}
            placeholder="Person name"
            disabled={saving}
            onChange={(e) => setNameInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSaveName();
            }}
          />
          <div className="face-name-actions">
            {currentPersonId ? (
              <>
                <button
                  type="button"
                  className="button-primary"
                  disabled={saving || !nameInput.trim() || nameInput.trim() === currentPerson?.name}
                  onClick={() => void renamePerson(nameInput)}
                >
                  Save name
                </button>
                {nameChanged && (
                  <button
                    type="button"
                    className="button-secondary"
                    disabled={saving || !nameInput.trim()}
                    onClick={() => void handleSplitToNew()}
                  >
                    Save as new person
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                className="button-primary"
                disabled={saving || !nameInput.trim()}
                onClick={() => void assignNewPerson(nameInput)}
              >
                Save name
              </button>
            )}
          </div>
        </div>

        {error && <p className="face-assign-error">{error}</p>}

        <div className="editor-dialog-actions face-assign-footer">
          {showSkip && onSkip && (
            <button type="button" className="button-secondary" disabled={saving} onClick={onSkip}>
              Skip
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
