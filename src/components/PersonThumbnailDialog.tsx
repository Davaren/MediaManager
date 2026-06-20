import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import FaceThumb from './FaceThumb';
import type { PersonWithStats } from '../shared/types';

interface Props {
  person: PersonWithStats;
  onSaved: (thumbnailFaceId: string) => void;
  onClose: () => void;
}

export default function PersonThumbnailDialog({ person, onSaved, onClose }: Props) {
  const [faceIds, setFaceIds] = useState<string[]>([]);
  const [selectedFaceId, setSelectedFaceId] = useState(person.thumbnailFaceId);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void api
      .listPersonFaces(person.id)
      .then((summary) => {
        if (cancelled) return;
        setFaceIds(summary.faceIds);
        setSelectedFaceId(summary.representativeFaceId ?? person.thumbnailFaceId);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [person.id, person.thumbnailFaceId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const saveThumbnail = async (faceId: string) => {
    if (faceId === person.thumbnailFaceId) {
      onClose();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.updatePerson(person.id, { representativeFaceId: faceId });
      onSaved(faceId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="people-merge-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="person-thumbnail-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="people-merge-dialog person-thumbnail-dialog">
        <h4 id="person-thumbnail-title">Choose thumbnail for {person.name}</h4>
        <p className="people-merge-hint">Pick the face to show in the people list.</p>

        {loading ? (
          <p className="people-empty">Loading faces…</p>
        ) : faceIds.length === 0 ? (
          <p className="people-empty">No face thumbnails available for this person.</p>
        ) : (
          <div className="person-thumbnail-grid" role="listbox" aria-label="Face thumbnails">
            {faceIds.map((faceId) => {
              const selected = faceId === selectedFaceId;
              return (
                <button
                  key={faceId}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`person-thumbnail-option${selected ? ' selected' : ''}`}
                  disabled={saving}
                  title={selected ? 'Current thumbnail' : 'Use as thumbnail'}
                  onClick={() => {
                    setSelectedFaceId(faceId);
                    void saveThumbnail(faceId);
                  }}
                >
                  <FaceThumb faceId={faceId} fallback={person.name} size="lg" />
                  {selected && <span className="person-thumbnail-check">✓</span>}
                </button>
              );
            })}
          </div>
        )}

        {error && <p className="face-assign-error">{error}</p>}

        <div className="editor-dialog-actions">
          <button type="button" className="button-secondary" disabled={saving} onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
