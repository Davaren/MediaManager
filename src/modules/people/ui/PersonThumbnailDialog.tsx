import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../../api';
import FaceThumb from './FaceThumb';
import AvatarCropEditor, { shouldReuseAvatarCrop } from '../../../components/AvatarCropEditor';
import type { FaceBox, PersonFaceOption, PersonWithStats } from '../../../shared/types';

interface Props {
  person: PersonWithStats;
  onSaved: (thumbnailFaceId: string) => void;
  onClose: () => void;
}

type Step = 'select' | 'crop';

export default function PersonThumbnailDialog({ person, onSaved, onClose }: Props) {
  const [step, setStep] = useState<Step>('select');
  const [faces, setFaces] = useState<PersonFaceOption[]>([]);
  const [selectedFace, setSelectedFace] = useState<PersonFaceOption | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentRepFaceId = person.thumbnailFaceId ?? person.representativeFaceId;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void api
      .listPersonFaces(person.id)
      .then((summary) => {
        if (cancelled) return;
        setFaces(summary.faces ?? []);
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
  }, [person.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (step === 'crop') {
        setStep('select');
        setSelectedFace(null);
        return;
      }
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, step]);

  const adjustFace = useMemo(() => {
    if (!currentRepFaceId) return null;
    return faces.find((f) => f.faceId === currentRepFaceId) ?? null;
  }, [currentRepFaceId, faces]);

  const openCropForFace = (face: PersonFaceOption) => {
    setSelectedFace(face);
    setStep('crop');
    setError(null);
  };

  const applyCrop = async (cropBox: FaceBox) => {
    if (!selectedFace) return;
    setSaving(true);
    setError(null);
    try {
      await api.updatePerson(person.id, {
        representativeFaceId: selectedFace.faceId,
        avatarCropBox: cropBox,
      });
      onSaved(selectedFace.faceId);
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
        <h4 id="person-thumbnail-title">
          {step === 'select' ? `Choose thumbnail for ${person.name}` : `Adjust thumbnail for ${person.name}`}
        </h4>

        {step === 'select' && (
          <>
            <p className="people-merge-hint">Pick a face, then adjust the portrait crop before applying.</p>
            {adjustFace && (
              <div className="person-thumbnail-adjust-row">
                <button
                  type="button"
                  className="button-secondary"
                  disabled={loading || saving}
                  onClick={() => openCropForFace(adjustFace)}
                >
                  Adjust framing for current thumbnail
                </button>
              </div>
            )}

            {loading ? (
              <p className="people-empty">Loading faces…</p>
            ) : faces.length === 0 ? (
              <p className="people-empty">No face thumbnails available for this person.</p>
            ) : (
              <div className="person-thumbnail-grid" role="listbox" aria-label="Face thumbnails">
                {faces.map((face) => {
                  const selected = face.faceId === currentRepFaceId;
                  return (
                    <button
                      key={face.faceId}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={`person-thumbnail-option${selected ? ' selected' : ''}`}
                      disabled={saving}
                      title={selected ? 'Current thumbnail — click to adjust crop' : 'Use as thumbnail'}
                      onClick={() => openCropForFace(face)}
                    >
                      <FaceThumb faceId={face.faceId} fallback={person.name} size="lg" />
                      {selected && <span className="person-thumbnail-check">✓</span>}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="editor-dialog-actions">
              <button type="button" className="button-secondary" disabled={saving} onClick={onClose}>
                Cancel
              </button>
            </div>
          </>
        )}

        {step === 'crop' && selectedFace && (
          <AvatarCropEditor
            photoId={selectedFace.cropPhotoId ?? selectedFace.photoId}
            faceBox={selectedFace.box}
            initialCropBox={
              shouldReuseAvatarCrop(selectedFace.faceId, currentRepFaceId, person.avatarCropBox)
                ? person.avatarCropBox
                : undefined
            }
            personName={person.name}
            saving={saving}
            onApply={(cropBox) => void applyCrop(cropBox)}
            onBack={() => setStep('select')}
            onCancel={onClose}
          />
        )}

        {error && <p className="face-assign-error">{error}</p>}
      </div>
    </div>,
    document.body,
  );
}
