import { useEffect, useState } from 'react';
import { api } from '../api';
import FaceThumb from './FaceThumb';
import PersonThumbnailDialog from './PersonThumbnailDialog';
import ReviewPhotoStrip from './ReviewPhotoStrip';
import type { PersonDetail, PersonWithStats } from '../shared/types';
import { thumbUrl } from '../mediaUrls';

type DetailTab = 'photos' | 'faces';

interface Props {
  person: PersonWithStats;
  onChanged: () => void;
  onFilterPerson?: (personId: string) => void;
  onNavigateReview?: () => void;
  onOpenPhoto?: (
    photoId: string,
    opts?: { highlightFaceIds?: string[]; scopePhotoIds?: string[] },
  ) => void;
  onMerge: (person: PersonWithStats) => void;
  onDelete: (person: PersonWithStats) => void;
}

export default function PersonDetailPane({
  person,
  onChanged,
  onFilterPerson,
  onNavigateReview,
  onOpenPhoto,
  onMerge,
  onDelete,
}: Props) {
  const [detail, setDetail] = useState<PersonDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<DetailTab>('photos');
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(person.name);
  const [thumbnailOpen, setThumbnailOpen] = useState(false);
  const [facePage, setFacePage] = useState(0);

  const FACES_PER_PAGE = 48;

  useEffect(() => {
    setNameInput(person.name);
    setEditingName(false);
    setFacePage(0);
    setLoading(true);
    void api
      .getPersonDetail(person.id)
      .then(setDetail)
      .finally(() => setLoading(false));
  }, [person.id, person.name]);

  const saveName = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed || trimmed === person.name) {
      setEditingName(false);
      setNameInput(person.name);
      return;
    }
    await api.updatePerson(person.id, { name: trimmed });
    onChanged();
    setEditingName(false);
  };

  const personFaceIds = detail?.faces.map((f) => f.faceId) ?? [];
  const pageFaces = detail?.faces.slice(
    facePage * FACES_PER_PAGE,
    (facePage + 1) * FACES_PER_PAGE,
  );
  const facePageCount = detail
    ? Math.max(1, Math.ceil(detail.faces.length / FACES_PER_PAGE))
    : 1;

  const openPhotoForPerson = (photoId: string, highlightFaceId?: string) => {
    const facesOnPhoto =
      detail?.faces.filter((f) => f.photoId === photoId).map((f) => f.faceId) ?? [];
    onOpenPhoto?.(photoId, {
      highlightFaceIds: highlightFaceId ? [highlightFaceId] : facesOnPhoto,
      scopePhotoIds: detail?.photoIds,
    });
  };

  if (loading && !detail) {
    return <div className="people-detail-pane loading">Loading…</div>;
  }

  return (
    <div className="people-detail-pane">
      <div className="person-detail-header">
        <FaceThumb faceId={person.thumbnailFaceId} fallback={person.name} size="lg" />
        <div className="person-detail-heading">
          {editingName ? (
            <input
              type="text"
              className="person-name-input"
              value={nameInput}
              autoFocus
              onChange={(e) => setNameInput(e.target.value)}
              onBlur={() => void saveName()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void saveName();
                if (e.key === 'Escape') {
                  setEditingName(false);
                  setNameInput(person.name);
                }
              }}
            />
          ) : (
            <button type="button" className="person-name-button" onClick={() => setEditingName(true)}>
              <h2>{person.name}</h2>
            </button>
          )}
          <p className="person-detail-stats">
            {person.photoCount} photo{person.photoCount === 1 ? '' : 's'} · {person.faceCount} face
            {person.faceCount === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      <div className="person-detail-toolbar">
        <button type="button" className="button-secondary" onClick={() => onFilterPerson?.(person.id)}>
          View in library
        </button>
        <button type="button" className="button-secondary" onClick={() => onMerge(person)}>
          Merge into…
        </button>
        <button type="button" className="button-secondary" onClick={() => setThumbnailOpen(true)}>
          Choose thumbnail
        </button>
        <button type="button" className="button-secondary" onClick={() => onDelete(person)}>
          Delete
        </button>
      </div>

      {person.faceCount === 0 ? (
        <div className="person-detail-empty">
          <p>No faces tagged yet. Tag faces in the library or review unassigned faces.</p>
          {onNavigateReview && (
            <button type="button" className="button-primary" onClick={onNavigateReview}>
              Go to Review
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="person-detail-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'photos'}
              className={tab === 'photos' ? 'active' : ''}
              onClick={() => setTab('photos')}
            >
              Photos
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'faces'}
              className={tab === 'faces' ? 'active' : ''}
              onClick={() => setTab('faces')}
            >
              Faces
            </button>
          </div>

          {tab === 'photos' ? (
            <div className="person-photo-grid">
              {(detail?.photoIds ?? []).map((photoId) => (
                <button
                  key={photoId}
                  type="button"
                  className="person-photo-cell"
                  onClick={() => openPhotoForPerson(photoId)}
                >
                  <img src={thumbUrl(photoId)} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="person-face-grid">
                {(pageFaces ?? []).map(({ faceId, photoId }) => (
                  <button
                    key={faceId}
                    type="button"
                    className="person-face-cell"
                    onClick={() => openPhotoForPerson(photoId, faceId)}
                  >
                    <FaceThumb faceId={faceId} fallback="?" size="md" />
                  </button>
                ))}
              </div>
              {facePageCount > 1 && (
                <div className="face-cluster-pagination">
                  <button
                    type="button"
                    className="button-secondary"
                    disabled={facePage === 0}
                    onClick={() => setFacePage((p) => p - 1)}
                  >
                    Previous
                  </button>
                  <span>
                    Page {facePage + 1} of {facePageCount}
                  </span>
                  <button
                    type="button"
                    className="button-secondary"
                    disabled={facePage >= facePageCount - 1}
                    onClick={() => setFacePage((p) => p + 1)}
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          )}

          {detail && detail.photoIds.length > 0 && tab === 'photos' && (
            <div className="person-detail-preview">
              <h4 className="review-section-label">Recent photos</h4>
              <ReviewPhotoStrip
                photoIds={detail.photoIds}
                highlightFaceIds={personFaceIds}
                limit={8}
                onOpenPhoto={(photoId) => openPhotoForPerson(photoId)}
              />
            </div>
          )}
        </>
      )}

      {thumbnailOpen && (
        <PersonThumbnailDialog
          person={person}
          onSaved={onChanged}
          onClose={() => setThumbnailOpen(false)}
        />
      )}
    </div>
  );
}
