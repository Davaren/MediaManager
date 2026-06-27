import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../api';
import { isBackupPhoto, isDownloadableBackupPhoto } from '../../../backupPhotos';
import { toastError } from '../../../lib/globalFeedback';
import FaceThumb from './FaceThumb';
import { LibraryToolbar } from '@modules/library';
import PersonThumbnailDialog from './PersonThumbnailDialog';
import CharacterReferenceSheetBuilder from './CharacterReferenceSheetBuilder';
import WindowedMediaGrid from '../../../components/WindowedMediaGrid';
import PreviewPane from '../../../components/PreviewPane';
import PreviewSheet from '../../../components/PreviewSheet';
import { MediaHostPreviewEmpty, MediaHostPreviewPanel } from '@kernel/media-host';
import SelectionActionBar from '../../../components/SelectionActionBar';
import EmptyState from '../../../components/ui/EmptyState';
import SegmentedControl from '../../../components/ui/SegmentedControl';
import ToolbarOverflowButton from '../../../components/ui/ToolbarOverflowButton';
import ViewLoading from '../../../components/ViewLoading';
import { MenuItem } from '../../../components/ui/Menu';
import { Toolbar, ToolbarGroups, ToolbarStart } from '../../../components/ui/Toolbar';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import { useOrchestrationPublish } from '../../../orchestration/OrchestrationProvider';
import { ViewerOrchestrationBridge } from '../../../orchestration/ViewerOrchestrationBridge';
import { PERSON_DETAIL_SESSION_KEY } from '../../../orchestration/sessionKeys';
import { useOrchestrationSubscriberBypassed } from '../../../hooks/useBypassToggles';
import { usePhotoLookup } from '../../../hooks/usePhotoLookup';
import { usePhotoCellTap } from '../../../hooks/usePhotoCellTap';
import { useLibraryGrid, libraryGridLoadedScopeIds } from '../../../kernel/library-grid';
import { useResize } from '../../../hooks/useResize';
import { useViewport } from '../../../hooks/useViewport';
import { isCompactLayout, supportsImageStraighten } from '../../../platform';
import { isRepairablePhoto } from '../../../shared/imageRepair';
import { loadLayoutPrefs, PREVIEW_PANEL_MAX_WIDTH, PREVIEW_PANEL_MIN_WIDTH, updateLayoutPrefs } from '../../../shared/layoutPrefs';
import { primaryLivePhotoViewId, normalizeLivePhotoSelectionId, normalizeLivePhotoSelectionIds } from '../../../shared/livePhotoView';
import type { PhotoGridHostActions } from '../../../shared/photoGridActions';
import type { GroupBy, ManagedLocation, PersonDetail, PersonWithStats, PhotoSummary, SortMode } from '../../../shared/types';
import { loadViewMode, saveViewMode, type LibraryViewMode } from '../../../shared/viewMode';
import type { PreviewPaneHandlers } from '../../../components/PreviewPane';
import type { PersonViewerContext } from './PersonPhotoViewerContextMenu';

type PersonPhotoPreviewHandlers = Omit<PreviewPaneHandlers, 'onNavigate' | 'onClose' | 'onOpenFullscreen'>;

type DetailTab = 'photos' | 'faces';

interface Props {
  person: PersonWithStats;
  locations: ManagedLocation[];
  onChanged: () => void;
  onFilterPerson?: (personId: string) => void;
  onNavigateReview?: () => void;
  onOpenPhoto?: (
    photoId: string,
    opts?: { highlightFaceIds?: string[]; scopePhotoIds?: string[] },
  ) => void;
  photoPreviewHandlers?: PersonPhotoPreviewHandlers;
  photoGridHostActions?: PhotoGridHostActions;
  onEmbedPersonPhotos?: (photoIds: string[]) => void;
  onExportPersonPhotos?: (photoIds: string[]) => void;
  onMerge: (person: PersonWithStats) => void;
  onDelete: (person: PersonWithStats) => void;
  onExport?: (person: PersonWithStats) => void;
}

export default function PersonDetailPane({
  person,
  locations,
  onChanged,
  onFilterPerson,
  onNavigateReview,
  onOpenPhoto,
  photoPreviewHandlers,
  photoGridHostActions,
  onEmbedPersonPhotos,
  onExportPersonPhotos,
  onMerge,
  onDelete,
  onExport,
}: Props) {
  const { layout, touchPrimary } = useViewport();
  const compact = isCompactLayout(layout);
  const showResizeHandle = layout === 'desktop';
  const previewResize = useResize({
    initial: useMemo(() => loadLayoutPrefs().previewWidth, []),
    min: PREVIEW_PANEL_MIN_WIDTH,
    max: PREVIEW_PANEL_MAX_WIDTH,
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
  const [builderOpen, setBuilderOpen] = useState(false);
  const [avatarFaceId, setAvatarFaceId] = useState<string | undefined>();
  const [facePage, setFacePage] = useState(0);
  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null);
  const [previewHighlightFaceIds, setPreviewHighlightFaceIds] = useState<string[] | undefined>();
  const [previewPanelOpen, setPreviewPanelOpen] = useState(() => loadLayoutPrefs().previewPanelOpen);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 250);
  const [viewMode, setViewMode] = useState<LibraryViewMode>(() => loadViewMode());
  const [sortMode, setSortMode] = useState<SortMode>('date-desc');
  const [groupBy, setGroupBy] = useState<GroupBy>('none');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const selectionPreviewBypassed = useOrchestrationSubscriberBypassed('selectionPreviewSync');
  const { registerHandlers, publish } = useOrchestrationPublish();

  const publishSelection = useCallback(
    (photoIds: string[], anchorId: string, anchorFlatIndex?: number) => {
      publish(
        'ui.selectionChanged',
        {
          sessionKey: PERSON_DETAIL_SESSION_KEY,
          photoIds,
          anchorId,
          anchorFlatIndex,
          previewSync: previewPanelOpen,
        },
        'client.selectionChanged',
      );
    },
    [publish, previewPanelOpen],
  );
  const publishSelectionRef = useRef(publishSelection);
  publishSelectionRef.current = publishSelection;

  const FACES_PER_PAGE = 48;

  const queryOptions = useMemo(
    () => ({
      personIds: [person.id],
      sort: sortMode,
      groupBy,
      search: debouncedSearch.trim() || undefined,
    }),
    [person.id, sortMode, groupBy, debouncedSearch],
  );

  const libraryGrid = useLibraryGrid(queryOptions, tab === 'photos');

  const scopePhotoIds = useMemo(
    () => {
      const loaded = libraryGridLoadedScopeIds(libraryGrid.getLoadedScopeIds);
      return loaded.length > 0 ? loaded : (detail?.photoIds ?? []);
    },
    [libraryGrid.getPhotoAt, libraryGrid.total, libraryGrid.loadedCount, detail?.photoIds],
  );

  const handleDeleteSelected = useCallback(
    (ids: string[]) => {
      photoGridHostActions?.onDeleteSelected?.(ids);
    },
    [photoGridHostActions],
  );

  useEffect(() => {
    return registerHandlers({
      bootstrapPersonDetailGrid: (mutatedPersonId) => {
        if (mutatedPersonId != null && mutatedPersonId !== person.id) return;
        void libraryGrid.bootstrap();
      },
    });
  }, [registerHandlers, libraryGrid.bootstrap, person.id]);

  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const valid = new Set(scopePhotoIds);
      const next = new Set([...prev].filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
    if (
      previewPhotoId &&
      scopePhotoIds.length > 0 &&
      !scopePhotoIds.includes(previewPhotoId)
    ) {
      setPreviewPhotoId(null);
    }
  }, [scopePhotoIds, previewPhotoId]);

  useEffect(() => {
    setNameInput(person.name);
    setEditingName(false);
    setFacePage(0);
    setPreviewPhotoId(null);
    setPreviewHighlightFaceIds(undefined);
    setSearchQuery('');
    setSelectedIds(new Set());
    setSelectionAnchorId(null);
    publishSelectionRef.current([], '', undefined);
    setLoading(true);
    setLoadError(null);
    void api
      .getPersonDetail(person.id)
      .then(setDetail)
      .catch((err) => setLoadError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
    return () => {
      publishSelectionRef.current([], '', undefined);
    };
  }, [person.id, person.name]);

  useEffect(() => {
    setAvatarFaceId(undefined);
  }, [person.id, person.thumbnailFaceId]);

  const displayThumbnailFaceId = avatarFaceId ?? person.thumbnailFaceId;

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

  const pageFaces = detail?.faces.slice(
    facePage * FACES_PER_PAGE,
    (facePage + 1) * FACES_PER_PAGE,
  );
  const facePageCount = detail
    ? Math.max(1, Math.ceil(detail.faces.length / FACES_PER_PAGE))
    : 1;

  const previewLookupIds = !previewPhotoId ? [] : [previewPhotoId];
  const { photosById: previewPhotosById, loading: previewLookupLoading } =
    usePhotoLookup(previewLookupIds);

  const resolvePreviewPhoto = useCallback(
    (id: string): PhotoSummary | undefined => {
      const fromLookup = previewPhotosById.get(id);
      if (fromLookup) return fromLookup;
      const idx = scopePhotoIds.indexOf(id);
      if (idx >= 0) return libraryGrid.getPhotoAt(idx);
      return undefined;
    },
    [previewPhotosById, scopePhotoIds, libraryGrid.getPhotoAt],
  );

  const previewPhoto = previewPhotoId ? resolvePreviewPhoto(previewPhotoId) : undefined;
  const previewNavIds =
    scopePhotoIds.length > 0 ? scopePhotoIds : previewPhotoId ? [previewPhotoId] : [];
  const previewNavIndex = previewPhotoId ? previewNavIds.indexOf(previewPhotoId) : -1;

  const openPhotoForPerson = useCallback(
    (photoId: string, highlightFaceId?: string) => {
      const viewId = primaryLivePhotoViewId(resolvePreviewPhoto(photoId), resolvePreviewPhoto) ?? photoId;
      const facesOnPhoto =
        detail?.faces.filter((f) => f.photoId === photoId).map((f) => f.faceId) ?? [];
      onOpenPhoto?.(viewId, {
        highlightFaceIds: highlightFaceId ? [highlightFaceId] : facesOnPhoto,
        scopePhotoIds,
      });
    },
    [detail?.faces, scopePhotoIds, onOpenPhoto, resolvePreviewPhoto],
  );

  const syncPreviewToSelection = useCallback(
    (photoId: string) => {
      if (selectionPreviewBypassed) return;
      if (!previewPanelOpen) return;
      const viewId = primaryLivePhotoViewId(resolvePreviewPhoto(photoId), resolvePreviewPhoto) ?? photoId;
      const facesOnPhoto =
        detail?.faces.filter((f) => f.photoId === photoId).map((f) => f.faceId) ?? [];
      setPreviewPhotoId(viewId);
      setPreviewHighlightFaceIds(facesOnPhoto);
    },
    [detail?.faces, previewPanelOpen, selectionPreviewBypassed, resolvePreviewPhoto],
  );

  const openPreviewForPerson = useCallback(
    (photoId: string, highlightFaceId?: string) => {
      const viewId = primaryLivePhotoViewId(resolvePreviewPhoto(photoId), resolvePreviewPhoto) ?? photoId;
      const facesOnPhoto =
        detail?.faces.filter((f) => f.photoId === photoId).map((f) => f.faceId) ?? [];
      setPreviewPhotoId(viewId);
      setPreviewHighlightFaceIds(highlightFaceId ? [highlightFaceId] : facesOnPhoto);
      setPreviewPanelOpen(true);
      updateLayoutPrefs({ previewPanelOpen: true });
    },
    [detail?.faces, resolvePreviewPhoto],
  );

  const closePreview = useCallback(() => {
    setPreviewPanelOpen(false);
    updateLayoutPrefs({ previewPanelOpen: false });
  }, []);

  const togglePreviewPanel = useCallback(() => {
    setPreviewPanelOpen((open) => {
      const next = !open;
      if (next) {
        setPreviewPhotoId((current) => {
          if (current) return current;
          if (selectionAnchorId) return selectionAnchorId;
          if (selectedIds.size > 0) return [...selectedIds][0];
          return current;
        });
      }
      updateLayoutPrefs({ previewPanelOpen: next });
      return next;
    });
  }, [selectionAnchorId, selectedIds]);

  const handleViewMode = useCallback((mode: LibraryViewMode) => {
    setViewMode(mode);
    saveViewMode(mode);
  }, []);

  const findPhotoFlatIndex = useCallback(
    (photoId: string) => {
      for (let i = 0; i < libraryGrid.total; i++) {
        if (libraryGrid.getPhotoAt(i)?.id === photoId) return i;
      }
      return -1;
    },
    [libraryGrid.getPhotoAt, libraryGrid.total],
  );

  const resolvePhotoById = useCallback(
    (id: string) => {
      const idx = findPhotoFlatIndex(id);
      if (idx >= 0) return libraryGrid.getPhotoAt(idx);
      return previewPhotosById.get(id);
    },
    [findPhotoFlatIndex, libraryGrid.getPhotoAt, previewPhotosById],
  );

  const resolveSelectionId = useCallback(
    (photo: PhotoSummary) => normalizeLivePhotoSelectionId(photo, photo.id, resolvePhotoById),
    [resolvePhotoById],
  );

  const handlePhotoSelect = useCallback(
    (
      photo: PhotoSummary,
      flatIndex: number,
      modifiers: { ctrl: boolean; shift: boolean; replace?: boolean },
    ) => {
      const selectionId = normalizeLivePhotoSelectionId(photo, photo.id, resolvePhotoById);

      if (modifiers.replace) {
        setSelectedIds(new Set([selectionId]));
        setSelectionAnchorId(selectionId);
        publishSelection([selectionId], selectionId, flatIndex);
        syncPreviewToSelection(selectionId);
        return;
      }

      if (modifiers.shift && selectionAnchorId) {
        const anchorId = normalizeLivePhotoSelectionId(
          resolvePhotoById(selectionAnchorId),
          selectionAnchorId,
          resolvePhotoById,
        );
        const anchorIdx = findPhotoFlatIndex(anchorId);
        if (anchorIdx >= 0) {
          const start = Math.min(anchorIdx, flatIndex);
          const end = Math.max(anchorIdx, flatIndex);
          const rangeIds: string[] = [];
          for (let i = start; i <= end; i++) {
            const cell = libraryGrid.getPhotoAt(i);
            if (cell) rangeIds.push(cell.id);
          }
          const nextIds = normalizeLivePhotoSelectionIds(rangeIds, resolvePhotoById);
          setSelectedIds(new Set(nextIds));
          setSelectionAnchorId(selectionId);
          publishSelection(nextIds, selectionId, flatIndex);
        } else {
          setSelectedIds(new Set([selectionId]));
          setSelectionAnchorId(selectionId);
          publishSelection([selectionId], selectionId, flatIndex);
        }
        syncPreviewToSelection(selectionId);
        return;
      }

      if (modifiers.ctrl) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(selectionId)) next.delete(selectionId);
          else next.add(selectionId);
          publishSelection([...next], selectionId, flatIndex);
          return next;
        });
        setSelectionAnchorId(selectionId);
        syncPreviewToSelection(selectionId);
        return;
      }

      setSelectedIds(new Set([selectionId]));
      setSelectionAnchorId(selectionId);
      publishSelection([selectionId], selectionId, flatIndex);
      syncPreviewToSelection(selectionId);
    },
    [
      findPhotoFlatIndex,
      libraryGrid.getPhotoAt,
      selectionAnchorId,
      syncPreviewToSelection,
      publishSelection,
      resolvePhotoById,
    ],
  );

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setSelectionAnchorId(null);
    publishSelection([], '', undefined);
  }, [publishSelection]);

  const isDownloadablePhoto = useCallback(
    (photo: PhotoSummary) => isDownloadableBackupPhoto(photo, locations),
    [locations],
  );

  const isDeletablePhoto = useCallback(
    (photo: PhotoSummary) => !isBackupPhoto(photo, locations),
    [locations],
  );

  const selectedReadOnly = useMemo(() => {
    for (const id of selectedIds) {
      const photo = resolvePhotoById(id);
      if (!photo) continue;
      if (isBackupPhoto(photo, locations)) return true;
    }
    return false;
  }, [selectedIds, resolvePhotoById, locations]);

  const selectedAllBackup = useMemo(() => {
    if (selectedIds.size === 0) return false;
    for (const id of selectedIds) {
      const photo = resolvePhotoById(id);
      if (!photo || !isBackupPhoto(photo, locations)) return false;
    }
    return true;
  }, [selectedIds, resolvePhotoById, locations]);

  const selectedHasDeletable = useMemo(() => {
    for (const id of selectedIds) {
      const photo = resolvePhotoById(id);
      if (photo && !isBackupPhoto(photo, locations)) return true;
    }
    return false;
  }, [selectedIds, resolvePhotoById, locations]);

  const singleStraightenSelection = useMemo(() => {
    if (selectedIds.size !== 1 || !supportsImageStraighten()) return undefined;
    const id = [...selectedIds][0]!;
    const photo = resolvePhotoById(id);
    if (!photo || !isRepairablePhoto(photo)) return undefined;
    return id;
  }, [selectedIds, resolvePhotoById]);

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
        const viewId = primaryLivePhotoViewId(resolvePreviewPhoto(photoId), resolvePreviewPhoto) ?? photoId;
        const facesOnPhoto =
          detail?.faces.filter((f) => f.photoId === photoId).map((f) => f.faceId) ?? [];
        setPreviewPhotoId(viewId);
        setPreviewHighlightFaceIds(facesOnPhoto);
      },
      onOpenFullscreen: () => openPhotoForPerson(previewPhotoId),
      onClose: closePreview,
    };
  }, [photoPreviewHandlers, detail?.faces, previewPhotoId, openPhotoForPerson, closePreview, resolvePreviewPhoto]);

  const setAvatar = useCallback(
    async (faceId: string) => {
      if (faceId === displayThumbnailFaceId) return;
      try {
        await api.updatePerson(person.id, { representativeFaceId: faceId });
        setAvatarFaceId(faceId);
        onChanged();
      } catch (err) {
        toastError(err instanceof Error ? err.message : String(err));
      }
    },
    [displayThumbnailFaceId, onChanged, person.id],
  );

  const personViewerContext = useMemo((): PersonViewerContext | undefined => {
    if (!previewPhotoId) return undefined;
    const facesOnPhoto = previewHighlightFaceIds?.length
      ? previewHighlightFaceIds
      : (detail?.faces.filter((f) => f.photoId === previewPhotoId).map((f) => f.faceId) ?? []);
    return {
      thumbnailFaceId: displayThumbnailFaceId,
      personFaceIdsOnPhoto: facesOnPhoto,
      onSetAvatar: (faceId) => void setAvatar(faceId),
      onChooseThumbnail: () => setThumbnailOpen(true),
    };
  }, [displayThumbnailFaceId, previewHighlightFaceIds, previewPhotoId, detail?.faces, setAvatar]);

  useEffect(() => {
    if (!previewPanelOpen || !previewPhotoId || !detail?.faces) return;
    setPreviewHighlightFaceIds((current) => {
      if (current?.length) return current;
      const faces = detail.faces.filter((f) => f.photoId === previewPhotoId).map((f) => f.faceId);
      return faces.length > 0 ? faces : current;
    });
  }, [previewPanelOpen, previewPhotoId, detail?.faces]);

  const photoCount = libraryGrid.total > 0 ? libraryGrid.total : person.photoCount;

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
    <div
      className={`person-detail-layout${previewPanelOpen && !compact ? ' person-detail-layout--preview-open' : ''}${tab === 'photos' ? ' person-detail-layout--photos-grid' : ''}`}
    >
      {previewPanelOpen && previewPhotoId ? (
        <ViewerOrchestrationBridge openPhotoId={previewPhotoId} />
      ) : null}
      <div className="people-detail-pane">
        <div className="person-detail-header-card">
          <div className="person-detail-header">
            <FaceThumb
              personId={person.id}
              faceId={displayThumbnailFaceId}
              fallback={person.name}
              size="lg"
            />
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
                {photoCount} photo{photoCount === 1 ? '' : 's'} · {person.faceCount} face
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
                  <button type="button" className="button-secondary" onClick={() => setBuilderOpen(true)}>
                    Character sheets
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
              <div className="person-photos-panel">
                <LibraryToolbar
                  viewMode={viewMode}
                  onViewModeChange={handleViewMode}
                  sortMode={sortMode}
                  onSortModeChange={setSortMode}
                  groupBy={groupBy}
                  onGroupByChange={setGroupBy}
                  previewPanel={
                    compact ? undefined : { open: previewPanelOpen, onToggle: togglePreviewPanel }
                  }
                  searchQuery={searchQuery}
                  onSearchQueryChange={setSearchQuery}
                  searchResultCount={debouncedSearch.trim() ? libraryGrid.total : undefined}
                  aria-label="Person photos controls"
                  startSlot={
                    <span className="count-pill">
                      {photoCount.toLocaleString()} photo{photoCount === 1 ? '' : 's'}
                    </span>
                  }
                />

                {selectedIds.size > 0 && photoGridHostActions ? (
                  <SelectionActionBar
                    count={selectedIds.size}
                    copyOnly={selectedAllBackup}
                    onSendToFolder={
                      photoGridHostActions.onSendToFolder
                        ? () => photoGridHostActions.onSendToFolder!([...selectedIds])
                        : undefined
                    }
                    onDownload={
                      selectedReadOnly && photoGridHostActions.onDownloadBackup
                        ? () => photoGridHostActions.onDownloadBackup!([...selectedIds])
                        : undefined
                    }
                    onExport={
                      onExportPersonPhotos ? () => onExportPersonPhotos([...selectedIds]) : undefined
                    }
                    onEmbedMetadata={
                      !selectedAllBackup && onEmbedPersonPhotos
                        ? () => onEmbedPersonPhotos([...selectedIds])
                        : undefined
                    }
                    onStraighten={
                      singleStraightenSelection && photoGridHostActions.onStraighten
                        ? () => photoGridHostActions.onStraighten!([singleStraightenSelection])
                        : undefined
                    }
                    onDelete={
                      selectedHasDeletable ? () => handleDeleteSelected([...selectedIds]) : undefined
                    }
                    onClear={clearSelection}
                  />
                ) : null}

                <WindowedMediaGrid
                  queryOptions={queryOptions}
                  enabled={tab === 'photos'}
                  store={libraryGrid}
                  className="library-body person-photos-grid-body"
                  viewMode={viewMode}
                  selectedPhotoId={selectionAnchorId}
                  selectedIds={selectedIds}
                  resolveSelectionId={resolveSelectionId}
                  onPreview={(id) => openPreviewForPerson(id)}
                  onOpen={(id) => openPhotoForPerson(id)}
                  onSelect={handlePhotoSelect}
                  onEdit={photoGridHostActions?.onEdit}
                  onShowSimilar={photoGridHostActions?.onShowSimilar}
                  onSendToFolder={photoGridHostActions?.onSendToFolder}
                  onAiAnalyze={photoGridHostActions?.onAiAnalyze}
                  onRepair={photoGridHostActions?.onRepair}
                  onStraighten={photoGridHostActions?.onStraighten}
                  onRestoreStraighten={photoGridHostActions?.onRestoreStraighten}
                  onDeleteSelected={handleDeleteSelected}
                  onSlideshow={photoGridHostActions?.onSlideshow}
                  onViewInMessages={photoGridHostActions?.onViewInMessages}
                  onDownloadBackup={photoGridHostActions?.onDownloadBackup}
                  isDownloadablePhoto={isDownloadablePhoto}
                  isDeletablePhoto={isDeletablePhoto}
                  renderEmpty={() => (
                    <div className="empty-state empty-state-filtered">
                      <h2>{debouncedSearch.trim() ? 'No matching media' : 'No photos'}</h2>
                      <p>
                        {debouncedSearch.trim()
                          ? 'Nothing matches your search. Try different keywords.'
                          : 'This person has no tagged photos yet.'}
                      </p>
                    </div>
                  )}
                />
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
          </>
        )}

        {thumbnailOpen && (
          <PersonThumbnailDialog
            person={person}
            onSaved={(thumbnailFaceId) => {
              setAvatarFaceId(thumbnailFaceId);
              onChanged();
            }}
            onClose={() => setThumbnailOpen(false)}
          />
        )}

        {builderOpen ? (
          <div className="modal-overlay character-sheet-builder-overlay" role="dialog" aria-modal="true">
            <div className="modal-panel character-sheet-builder-panel">
              <CharacterReferenceSheetBuilder
                personId={person.id}
                personName={person.name}
                onClose={() => setBuilderOpen(false)}
              />
            </div>
          </div>
        ) : null}

        {compact && previewPanelOpen && previewPhoto && previewHandlers && (
          <PreviewSheet
            photo={previewPhoto}
            index={Math.max(previewNavIndex, 0)}
            total={previewNavIds.length}
            photoIds={previewNavIds}
            highlightFaceIds={previewHighlightFaceIds}
            handlers={previewHandlers}
            personViewerContext={personViewerContext}
          />
        )}
      </div>

      <MediaHostPreviewPanel
        open={!compact && previewPanelOpen}
        compact={false}
        resize={previewResize}
        showResizeHandle={showResizeHandle}
        onClose={closePreview}
        desktopPreview={
          previewPhoto && previewHandlers ? (
            <PreviewPane
              photo={previewPhoto}
              index={Math.max(previewNavIndex, 0)}
              total={previewNavIds.length}
              photoIds={previewNavIds}
              highlightFaceIds={previewHighlightFaceIds}
              handlers={previewHandlers}
              personViewerContext={personViewerContext}
            />
          ) : previewPhotoId && previewLookupLoading && !previewPhoto ? (
            <MediaHostPreviewEmpty onClose={closePreview} message="Loading…" />
          ) : (
            <MediaHostPreviewEmpty onClose={closePreview} />
          )
        }
      />
    </div>
  );
}
