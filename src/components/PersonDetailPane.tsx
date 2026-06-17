import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import FaceThumb from './FaceThumb';
import PersonThumbnailDialog from './PersonThumbnailDialog';
import PreviewPane from './PreviewPane';
import PreviewSheet from './PreviewSheet';
import ResizeHandle from './ResizeHandle';
import ReviewPhotoStrip from './ReviewPhotoStrip';
import EmptyState from './ui/EmptyState';
import SegmentedControl from './ui/SegmentedControl';
import ToolbarOverflowButton from './ui/ToolbarOverflowButton';
import { MenuItem } from './ui/Menu';
import { Toolbar, ToolbarGroups, ToolbarStart } from './ui/Toolbar';
import { usePhotoLookup } from '../hooks/usePhotoLookup';
import { usePhotoCellTap } from '../hooks/usePhotoCellTap';
import { useResize } from '../hooks/useResize';
import { useViewport } from '../hooks/useViewport';
import { isCompactLayout } from '../platform';
import { loadLayoutPrefs, updateLayoutPrefs } from '../shared/layoutPrefs';
import type { PersonDetail, PersonWithStats } from '../shared/types';
import { thumbUrl } from '../mediaUrls';
import type { PreviewPaneHandlers } from './PreviewPane';

type PersonPhotoPreviewHandlers = Omit<PreviewPaneHandlers, 'onNavigate' | 'onClose' | 'onOpenFullscreen'>;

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
  photoPreviewHandlers?: PersonPhotoPreviewHandlers;
  onMerge: (person: PersonWithStats) => void;
  onDelete: (person: PersonWithStats) => void;
  onExport?: (person: PersonWithStats) => void;
}

export default function PersonDetailPane({
  person,
  onChanged,
  onFilterPerson,
  onNavigateReview,
  onOpenPhoto,
  photoPreviewHandlers,
  onMerge,
  onDelete,
  onExport,
}: Props) {
  const { layout, touchPrimary } = useViewport();
  const compact = isCompactLayout(layout);
  const showResizeHandle = layout === 'desktop';
  const previewResize = useResize({
    initial: useMemo(() => loadLayoutPrefs().previewWidth, []),
    min: 260,
    axis: 'horizontal',
    invert: true,
    onCommit: (previewWidth) => updateLayoutPrefs({ previewWidth }),
  });
  const { handleClick: handlePhotoCellTap, handleDoubleClick: handlePhotoCellDoubleTap } =
    usePhotoCellTap(touchPrimary);
  const [detail, setDetail] = useState<PersonDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>('photos');
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(person.name);
  const [thumbnailOpen, setThumbnailOpen] = useState(false);
  const [facePage, setFacePage] = useState(0);
  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null);
  const [previewHighlightFaceIds, setPreviewHighlightFaceIds] = useState<string[] | undefined>();

  const FACES_PER_PAGE = 48;

  useEffect(() => {
    setNameInput(person.name);
    setEditingName(false);
    setFacePage(0);
    setPreviewPhotoId(null);
    setPreviewHighlightFaceIds(undefined);
    setLoading(true);
    setLoadError(null);
    void api
      .getPersonDetail(person.id)
      .then(setDetail)
      .catch((err) => setLoadError(err instanceof Error ? err.message : String(err)))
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

  const personPhotoIds = detail?.photoIds ?? [];
  const { photosById } = usePhotoLookup(personPhotoIds);
  const previewPhoto = previewPhotoId ? photosById.get(previewPhotoId) : undefined;
  const previewNavIndex = previewPhotoId ? personPhotoIds.indexOf(previewPhotoId) : -1;
  const previewNavIds = previewNavIndex >= 0 ? personPhotoIds : previewPhotoId ? [previewPhotoId] : [];

  const openPhotoForPerson = useCallback(
    (photoId: string, highlightFaceId?: string) => {
      const facesOnPhoto =
        detail?.faces.filter((f) => f.photoId === photoId).map((f) => f.faceId) ?? [];
      onOpenPhoto?.(photoId, {
        highlightFaceIds: highlightFaceId ? [highlightFaceId] : facesOnPhoto,
        scopePhotoIds: detail?.photoIds,
      });
    },
    [detail?.faces, detail?.photoIds, onOpenPhoto],
  );

  const openPreviewForPerson = useCallback(
    (photoId: string, highlightFaceId?: string) => {
      const facesOnPhoto =
        detail?.faces.filter((f) => f.photoId === photoId).map((f) => f.faceId) ?? [];
      setPreviewPhotoId(photoId);
      setPreviewHighlightFaceIds(highlightFaceId ? [highlightFaceId] : facesOnPhoto);
    },
    [detail?.faces],
  );

  const closePreview = useCallback(() => {
    setPreviewPhotoId(null);
    setPreviewHighlightFaceIds(undefined);
  }, []);

  const photoTapAction = useCallback(
    (photoId: string, highlightFaceId?: string) => ({
      onSingle: () => openPreviewForPerson(photoId, highlightFaceId),
      onDouble: () => openPhotoForPerson(photoId, highlightFaceId),
    }),
    [openPreviewForPerson, openPhotoForPerson],
  );

  const handlePhotoCellClick = (
    photoId: string,
    highlightFaceId: string | undefined,
    e: React.MouseEvent,
  ) => {
    handlePhotoCellTap(photoId, e, photoTapAction(photoId, highlightFaceId));
  };

  const handlePhotoCellDoubleClick = (photoId: string, highlightFaceId?: string) => {
    handlePhotoCellDoubleTap(photoTapAction(photoId, highlightFaceId));
  };

  const previewHandlers = useMemo((): PreviewPaneHandlers | undefined => {
    if (!photoPreviewHandlers || !previewPhotoId) return undefined;
    return {
      ...photoPreviewHandlers,
      onNavigate: (photoId) => {
        const facesOnPhoto =
          detail?.faces.filter((f) => f.photoId === photoId).map((f) => f.faceId) ?? [];
        setPreviewPhotoId(photoId);
        setPreviewHighlightFaceIds(facesOnPhoto);
      },
      onOpenFullscreen: () => openPhotoForPerson(previewPhotoId),
      onClose: closePreview,
    };
  }, [photoPreviewHandlers, detail?.faces, previewPhotoId, openPhotoForPerson, closePreview]);

  if (loadError && !detail) {
    return (
      <div className="people-detail-pane">
        <div className="phone-error" role="alert">
          {loadError}
        </div>
      </div>
    );
  }

  if (loading && !detail) {
    return <div className="people-detail-pane loading">Loading…</div>;
  }

  const overflowMenu = (
    <>
      {onExport && (
        <MenuItem disabled={person.photoCount === 0} onSelect={() => onExport(person)}>
          Export person…
        </MenuItem>
      )}
      <MenuItem onSelect={() => onMerge(person)}>Merge into…</MenuItem>
      <MenuItem onSelect={() => setThumbnailOpen(true)}>Choose thumbnail</MenuItem>
      <MenuItem variant="danger" onSelect={() => onDelete(person)}>
        Delete person
      </MenuItem>
    </>
  );

  return (
    <div className={`person-detail-layout${previewPhoto ? ' person-detail-layout--preview-open' : ''}`}>
    <div className="people-detail-pane">
      <div className="person-detail-header-card">
        <div className="person-detail-header">
          <FaceThumb personId={person.id} faceId={person.thumbnailFaceId} fallback={person.name} size="lg" />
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

        <Toolbar aria-label="Person actions" className="person-detail-toolbar">
          <ToolbarStart>
            <button
              type="button"
              className="button-primary person-detail-primary-action"
              onClick={() => onFilterPerson?.(person.id)}
            >
              View in library
            </button>
          </ToolbarStart>
          <ToolbarGroups>
            {!compact && (
              <>
                {onExport && (
                  <button
                    type="button"
                    className="button-secondary"
                    disabled={person.photoCount === 0}
                    onClick={() => onExport(person)}
                  >
                    Export…
                  </button>
                )}
                <button type="button" className="button-secondary" onClick={() => onMerge(person)}>
                  Merge into…
                </button>
                <button type="button" className="button-secondary" onClick={() => setThumbnailOpen(true)}>
                  Choose thumbnail
                </button>
                <button type="button" className="button-secondary" onClick={() => onDelete(person)}>
                  Delete
                </button>
              </>
            )}
            {compact && (
              <ToolbarOverflowButton label="Person actions" align="right">
                {overflowMenu}
              </ToolbarOverflowButton>
            )}
          </ToolbarGroups>
        </Toolbar>
      </div>

      {person.faceCount === 0 ? (
        <EmptyState
          className="person-detail-empty"
          title="No faces tagged yet"
          description="Tag faces in the library or review unassigned faces."
          action={
            onNavigateReview ? (
              <button type="button" className="button-primary" onClick={onNavigateReview}>
                Go to Review
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <SegmentedControl
            value={tab}
            options={[
              { value: 'photos', label: 'Photos' },
              { value: 'faces', label: 'Faces' },
            ]}
            onChange={setTab}
            aria-label="Person media"
            className="person-detail-tabs"
          />

          {tab === 'photos' ? (
            <div className="person-photo-grid">
              {(detail?.photoIds ?? []).map((photoId) => (
                <button
                  key={photoId}
                  type="button"
                  className="person-photo-cell"
                  onClick={(e) => handlePhotoCellClick(photoId, undefined, e)}
                  onDoubleClick={() => handlePhotoCellDoubleClick(photoId)}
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
                    onClick={(e) => handlePhotoCellClick(photoId, faceId, e)}
                    onDoubleClick={() => handlePhotoCellDoubleClick(photoId, faceId)}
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
                touchPrimary={touchPrimary}
                onOpenPhoto={(photoId) => openPhotoForPerson(photoId)}
                onPreviewPhoto={(photoId) => openPreviewForPerson(photoId)}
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

      {compact && previewPhoto && previewHandlers && (
        <PreviewSheet
          photo={previewPhoto}
          index={Math.max(previewNavIndex, 0)}
          total={previewNavIds.length}
          photoIds={previewNavIds}
          highlightFaceIds={previewHighlightFaceIds}
          handlers={previewHandlers}
        />
      )}
    </div>

      {!compact && previewPhoto && previewHandlers && (
        <div className="preview-pane-wrap" style={{ width: previewResize.size }}>
          {showResizeHandle && (
            <ResizeHandle
              axis="horizontal"
              edge="start"
              label="Resize preview panel"
              onPointerDown={previewResize.onPointerDown}
            />
          )}
          <PreviewPane
            photo={previewPhoto}
            index={Math.max(previewNavIndex, 0)}
            total={previewNavIds.length}
            photoIds={previewNavIds}
            highlightFaceIds={previewHighlightFaceIds}
            handlers={previewHandlers}
          />
        </div>
      )}
    </div>
  );
}
