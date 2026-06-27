import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { RefObject } from 'react';
import { api } from '../../api';
import { isBackupLocation } from '../../backupPhotos';
import { useLibraryGrid, libraryGridLoadedScopeIds, libraryGridPhotoIdsInFlatRange } from '@kernel/library-grid';
import { useLibraryRefreshPolicy } from '../../hooks/useLibraryRefreshPolicy';
import { useLibraryGridRefreshGate } from '../../hooks/useLibraryGridRefreshGate';
import { prefetchMediaRange } from '../../media/MediaPrefetch';
import { usePhotoLookup } from '../../hooks/usePhotoLookup';
import { getPhotoFromCache } from '@kernel/photo-cache';
import { usePhotoCacheSync } from '@kernel/photo-cache';
import { useResize } from '../../hooks/useResize';
import { useOrchestrationPublish } from '../../orchestration/OrchestrationProvider';
import { LIBRARY_SESSION_KEY } from '../../orchestration/sessionKeys';
import { isSubscriberSkipped } from '../../orchestration/bypass';
import { markLibraryDataReady } from '../../shell/bootMetrics';
import { bootMark, bootMarkOnce } from '../../shared/bootLog';
import { noteAppLoadBypassed, noteAppLoadMilestone } from '../../shell/appLoadLog';
import {
  fromPhotosQueryOptions,
  hasActiveLibraryFilters as isLibrarySearchActive,
  toPhotosQueryOptions,
  type LibrarySearchState,
} from '../../shared/librarySearch';
import {
  loadLayoutPrefs,
  PREVIEW_PANEL_MAX_WIDTH,
  PREVIEW_PANEL_MIN_WIDTH,
  requestPreviewDetails,
  updateLayoutPrefs,
} from '../../shared/layoutPrefs';
import {
  filterHiddenLivePhotoCompanionIds,
  normalizeLivePhotoSelectionId,
  normalizeLivePhotoSelectionIds,
  primaryLivePhotoViewId,
} from '../../shared/livePhotoView';
import { photoDisplayRevision } from '../../shared/photoDisplayRevision';
import type { PhotoSummary, PhotosQueryOptions, PhotosSyncResult, Settings } from '../../shared/types';
import { useLibraryFilters } from './useLibraryFilters';
import { useSearchHub } from './ui/search/useSearchHub';
import { registerLibraryOrchestration } from './orchestration/register';

export interface LibrarySessionControllerOptions {
  queryClient: QueryClient;
  settings: Settings;
  settingsEnabled: boolean;
  catalogReady: boolean;
  libraryPhotosLoadEnabled: boolean;
  libraryRouteFocused: boolean;
  peopleRouteFocused: boolean;
  hideLivePhotoCompanions: boolean;
  lightboxPhotoId: string | null;
  setLightboxPhotoId: (id: string | null) => void;
  sendToFolderIds: string[] | null;
  goToLibrary: (locationId?: string, title?: string) => void;
  scheduleReviewStatsInvalidation: () => void;
  setPersonDetailSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
}

export function useLibrarySessionController(options: LibrarySessionControllerOptions) {
  const {
    queryClient,
    settings,
    settingsEnabled,
    catalogReady,
    libraryPhotosLoadEnabled,
    libraryRouteFocused,
    peopleRouteFocused,
    hideLivePhotoCompanions,
    lightboxPhotoId,
    setLightboxPhotoId,
    sendToFolderIds,
    goToLibrary,
    scheduleReviewStatsInvalidation,
    setPersonDetailSelectedIds,
  } = options;

  const filters = useLibraryFilters();
  const searchHub = useSearchHub();
  const { registerHandlers, publish } = useOrchestrationPublish();

  const [catalogTotal, setCatalogTotal] = useState(0);
  const removedFromLibraryRef = useRef<Set<string>>(new Set());
  const libraryDeltaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingLibraryDeltaRef = useRef<PhotosSyncResult | null>(null);
  const applyLibrarySyncDeltaRef = useRef<(delta: PhotosSyncResult) => void>(() => {});

  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null);
  const [previewFlatIndex, setPreviewFlatIndex] = useState<number | null>(null);
  const [previewPanelOpen, setPreviewPanelOpen] = useState(() => loadLayoutPrefs().previewPanelOpen);
  const [navScopeIds, setNavScopeIds] = useState<string[] | null>(null);
  const [startSlideshow, setStartSlideshow] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const [similarFilter, setSimilarFilter] = useState<{
    anchorId: string;
    anchorName: string;
    matchIds: { id: string; distance: number }[];
  } | null>(null);
  const [similarLoading, setSimilarLoading] = useState(false);

  const [layoutPrefs] = useState(() => loadLayoutPrefs());
  const previewResize = useResize({
    initial: layoutPrefs.previewWidth,
    min: PREVIEW_PANEL_MIN_WIDTH,
    max: PREVIEW_PANEL_MAX_WIDTH,
    axis: 'horizontal',
    invert: true,
    onCommit: (previewWidth) => updateLayoutPrefs({ previewWidth }),
  });

  const librarySyncDebounceMs = useCallback((delta: PhotosSyncResult) => {
    if (delta.removed.length > 0) return 0;
    if (delta.added.length > 0) return 1500;
    const hints = delta.changeHints ? Object.values(delta.changeHints).flat() : [];
    if (hints.length > 0 && hints.every((scope) => scope === 'metadata' || scope === 'edit-overlay')) {
      return 400;
    }
    return 1500;
  }, []);

  const queueLibrarySyncDelta = useCallback(
    (delta: PhotosSyncResult) => {
      if (isSubscriberSkipped('libraryGridDelta')) return;
      pendingLibraryDeltaRef.current = delta;
      if (libraryDeltaTimerRef.current) clearTimeout(libraryDeltaTimerRef.current);
      libraryDeltaTimerRef.current = setTimeout(() => {
        libraryDeltaTimerRef.current = null;
        const pending = pendingLibraryDeltaRef.current;
        pendingLibraryDeltaRef.current = null;
        if (!pending) return;
        startTransition(() => {
          applyLibrarySyncDeltaRef.current(pending);
        });
      }, librarySyncDebounceMs(delta));
    },
    [librarySyncDebounceMs],
  );

  const { syncPhotos } = usePhotoCacheSync(queueLibrarySyncDelta);

  const libraryQueryOptions = useMemo(() => {
    const locs = settings?.locations ?? [];
    const locationIds = filters.locationFilter === 'all' ? undefined : [filters.locationFilter];
    const activeLoc = locs.find((l) => l.id === filters.locationFilter);
    const locationBackupSource =
      activeLoc && isBackupLocation(activeLoc) && filters.backupSourceFilter !== 'all'
        ? filters.backupSourceFilter
        : undefined;

    const queryOptions = toPhotosQueryOptions(filters.librarySearchState, locationIds);

    if (similarFilter) {
      return {
        ...queryOptions,
        photoIds: [similarFilter.anchorId, ...similarFilter.matchIds.map((m) => m.id)],
        groupBy: 'none' as const,
        backupSource: queryOptions.backupSource ?? locationBackupSource,
      };
    }

    return {
      ...queryOptions,
      backupSource: queryOptions.backupSource ?? locationBackupSource,
    };
  }, [settings?.locations, filters.locationFilter, filters.librarySearchState, similarFilter, filters.backupSourceFilter]);

  const libraryQueryEnabled =
    libraryPhotosLoadEnabled &&
    settingsEnabled &&
    catalogReady &&
    (libraryRouteFocused || similarFilter != null);

  const libraryGrid = useLibraryGrid(
    libraryQueryOptions,
    libraryQueryEnabled,
    settings.hideNsfw !== false,
  );
  const catalogPending = libraryPhotosLoadEnabled && settingsEnabled && !catalogReady;

  const {
    pendingRefresh: pendingLibraryGridRefresh,
    confirmBeforeFullRefresh,
    applyPendingRefresh: applyPendingLibraryGridRefresh,
    dismissPendingRefresh: dismissPendingLibraryGridRefresh,
    onFullRefreshDeferred: onLibraryGridFullRefreshDeferred,
  } = useLibraryGridRefreshGate(libraryGrid);

  const applyLibrarySyncDelta = useLibraryRefreshPolicy(libraryGrid, {
    tagFilters: filters.tagFilters,
    debounceMs: librarySyncDebounceMs,
    beforeFullRefresh: confirmBeforeFullRefresh,
    onFullRefreshDeferred: onLibraryGridFullRefreshDeferred,
  });

  applyLibrarySyncDeltaRef.current = (delta) => {
    for (const id of delta.removed) removedFromLibraryRef.current.add(id);
    applyLibrarySyncDelta(delta);
  };

  const sections = useMemo(() => {
    if (!similarFilter) return [];
    const order = new Map<string, number>();
    order.set(similarFilter.anchorId, 0);
    similarFilter.matchIds.forEach((m, i) => order.set(m.id, i + 1));
    const photos: PhotoSummary[] = [];
    for (let i = 0; i < libraryGrid.total; i++) {
      const photo = libraryGrid.getPhotoAt(i);
      if (photo) photos.push(photo);
    }
    photos.sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
    return [{ title: `Similar to ${similarFilter.anchorName}`, photos }];
  }, [similarFilter, libraryGrid.total, libraryGrid.loadedCount, libraryGrid.getPhotoAt]);

  const librarySortedIds = useMemo(() => {
    if (similarFilter && sections.length > 0) {
      return sections.flatMap((s) => s.photos.map((p) => p.id));
    }
    return libraryGridLoadedScopeIds(libraryGrid.getLoadedScopeIds);
  }, [similarFilter, sections, libraryGrid.getLoadedScopeIds, libraryGrid.loadedCount]);

  const lookupPhotoIds = useMemo(() => {
    const ids = new Set<string>();
    for (const id of selectedIds) ids.add(id);
    if (sendToFolderIds) {
      for (const id of sendToFolderIds) ids.add(id);
    }
    return [...ids];
  }, [selectedIds, sendToFolderIds]);

  const { photosById: lookupPhotosById, loading: lookupLoading } = usePhotoLookup(lookupPhotoIds);

  const resolvePhotoById = useCallback(
    (id: string): PhotoSummary | undefined => {
      const cached = lookupPhotosById.get(id);
      if (cached) return cached;
      return libraryGrid.findCellById(id);
    },
    [lookupPhotosById, libraryGrid.findCellById],
  );

  const resolveSelectionId = useCallback(
    (photo: PhotoSummary) => normalizeLivePhotoSelectionId(photo, photo.id, resolvePhotoById),
    [resolvePhotoById],
  );

  const filterViewerPhotoIds = useCallback(
    (ids: string[]) =>
      filterHiddenLivePhotoCompanionIds(ids, resolvePhotoById, hideLivePhotoCompanions),
    [resolvePhotoById, hideLivePhotoCompanions],
  );

  const visibleTotal = similarFilter ? sections.reduce((n, s) => n + s.photos.length, 0) : libraryGrid.total;
  const catalogHasContent = catalogTotal > 0;

  useEffect(() => {
    if (!libraryQueryEnabled) return;
    const locationIds = filters.locationFilter === 'all' ? undefined : [filters.locationFilter];
    void api
      .queryPhotosSnapshot({ locationIds, kind: 'all' })
      .then((snapshot) => setCatalogTotal(snapshot.total))
      .catch(() => setCatalogTotal(libraryGrid.total));
  }, [libraryQueryEnabled, settings?.locations, filters.locationFilter, libraryGrid.total]);

  const visiblePhotoIds = useMemo(
    () => filterViewerPhotoIds(librarySortedIds),
    [librarySortedIds, filterViewerPhotoIds],
  );

  const browsePhotoIds = useMemo(
    () => filterViewerPhotoIds(navScopeIds && navScopeIds.length > 0 ? navScopeIds : librarySortedIds),
    [navScopeIds, librarySortedIds, filterViewerPhotoIds],
  );

  const handleEditorSaved = useCallback(
    (photoId: string) => {
      const cached = getPhotoFromCache(queryClient, photoId);
      if (cached) libraryGrid.applyPatch([cached]);
    },
    [queryClient, libraryGrid.applyPatch],
  );

  const handlePhotoMetadataSaved = useCallback(
    (photoId: string) => {
      const cached = getPhotoFromCache(queryClient, photoId);
      if (cached) libraryGrid.applyPatch([cached]);
    },
    [queryClient, libraryGrid.applyPatch],
  );

  const ensurePreviewPhotoAtIndex = useCallback(
    (photoId: string, flatIndex: number) => {
      if (similarFilter || flatIndex < 0) return;
      const loaded = libraryGrid.getPhotoAt(flatIndex);
      if (loaded?.id === photoId) return;
      void libraryGrid.ensureLoadedIndex(flatIndex);
    },
    [similarFilter, libraryGrid.getPhotoAt, libraryGrid.ensureLoadedIndex],
  );

  const resolvePreviewFlatIndex = useCallback(
    (photoId: string, flatIndex?: number): number => {
      if (flatIndex != null && flatIndex >= 0) return flatIndex;
      if (previewPhotoId === photoId && previewFlatIndex != null && previewFlatIndex >= 0) {
        return previewFlatIndex;
      }
      if (similarFilter && sections.length > 0) {
        let idx = 0;
        for (const section of sections) {
          for (const photo of section.photos) {
            if (photo.id === photoId) return idx;
            idx += 1;
          }
        }
        return -1;
      }
      for (let i = 0; i < libraryGrid.total; i++) {
        const cell = libraryGrid.getPhotoAt(i);
        if (cell?.id === photoId) return i;
      }
      return -1;
    },
    [previewPhotoId, previewFlatIndex, similarFilter, sections, libraryGrid.getPhotoAt, libraryGrid.total],
  );

  const syncPreviewToSelection = useCallback(
    (photoId: string, flatIndex?: number) => {
      if (isSubscriberSkipped('selectionPreviewSync')) return;
      if (!previewPanelOpen) return;
      const photo = resolvePhotoById(photoId);
      const viewId = primaryLivePhotoViewId(photo, resolvePhotoById) ?? photoId;
      setNavScopeIds(null);
      setStartSlideshow(false);
      setPreviewPhotoId(viewId);
      if (flatIndex != null && flatIndex >= 0) setPreviewFlatIndex(flatIndex);
    },
    [previewPanelOpen, resolvePhotoById],
  );

  useEffect(() => {
    return registerLibraryOrchestration(
      { api, queryClient, registerHandlers },
      {
        queueLibrarySyncDelta,
        invalidateReviewStats: scheduleReviewStatsInvalidation,
        bootstrapLibraryGrid: () => {
          const reason =
            'A folder scan finished. Refresh the library grid to show new or updated photos.';
          if (!libraryRouteFocused) {
            onLibraryGridFullRefreshDeferred('bootstrap', reason);
            return;
          }
          void (async () => {
            const ok = await confirmBeforeFullRefresh('bootstrap', reason);
            if (!ok) return;
            startTransition(() => {
              void libraryGrid.bootstrap();
            });
          })();
        },
        syncPreviewToSelection: (sessionKey, photoId, flatIndex) => {
          if (sessionKey !== LIBRARY_SESSION_KEY) return;
          syncPreviewToSelection(photoId, flatIndex);
        },
        syncPersonDetailSelection: (photoIds) => {
          setPersonDetailSelectedIds((prev) => {
            if (prev.length === photoIds.length && prev.every((id, i) => id === photoIds[i])) {
              return prev;
            }
            return photoIds;
          });
        },
        ensurePreviewPhotoAtIndex: (sessionKey, photoId, flatIndex) => {
          if (sessionKey !== LIBRARY_SESSION_KEY) return;
          ensurePreviewPhotoAtIndex(photoId, flatIndex);
        },
        handleEditorSaved,
        handlePhotoMetadataSaved,
      },
    );
  }, [
    registerHandlers,
    queryClient,
    queueLibrarySyncDelta,
    scheduleReviewStatsInvalidation,
    libraryGrid.bootstrap,
    confirmBeforeFullRefresh,
    libraryRouteFocused,
    onLibraryGridFullRefreshDeferred,
    syncPreviewToSelection,
    ensurePreviewPhotoAtIndex,
    handleEditorSaved,
    handlePhotoMetadataSaved,
    setPersonDetailSelectedIds,
  ]);

  useEffect(
    () => () => {
      if (libraryDeltaTimerRef.current) clearTimeout(libraryDeltaTimerRef.current);
    },
    [],
  );

  const libraryPhotosMilestoneLoggedRef = useRef(false);
  useEffect(() => {
    if (!libraryPhotosLoadEnabled) {
      if (!libraryPhotosMilestoneLoggedRef.current) {
        libraryPhotosMilestoneLoggedRef.current = true;
        noteAppLoadBypassed('libraryPhotos');
      }
      return;
    }
    if (!libraryQueryEnabled || libraryGrid.loading || libraryPhotosMilestoneLoggedRef.current) return;
    libraryPhotosMilestoneLoggedRef.current = true;
    noteAppLoadMilestone('libraryPhotos', { total: libraryGrid.total });
  }, [libraryPhotosLoadEnabled, libraryQueryEnabled, libraryGrid.loading, libraryGrid.total]);

  const libraryReadyLoggedRef = useRef(false);
  useEffect(() => {
    if (!libraryGrid.loading && libraryRouteFocused && !libraryReadyLoggedRef.current) {
      libraryReadyLoggedRef.current = true;
      markLibraryDataReady({ total: libraryGrid.total });
    }
  }, [libraryGrid.loading, libraryRouteFocused, libraryGrid.total]);

  const publishSelection = useCallback(
    (photoIds: string[], anchorId: string, anchorFlatIndex?: number) => {
      publish(
        'ui.selectionChanged',
        {
          sessionKey: LIBRARY_SESSION_KEY,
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
        return;
      }

      if (modifiers.shift && selectionAnchorId) {
        const anchorId = normalizeLivePhotoSelectionId(
          resolvePhotoById(selectionAnchorId),
          selectionAnchorId,
          resolvePhotoById,
        );
        const anchorIdx = similarFilter
          ? visiblePhotoIds.indexOf(anchorId)
          : resolvePreviewFlatIndex(anchorId);
        if (anchorIdx >= 0) {
          const start = Math.min(anchorIdx, flatIndex);
          const end = Math.max(anchorIdx, flatIndex);
          const rangeIds = similarFilter
            ? visiblePhotoIds.slice(start, end + 1)
            : libraryGridPhotoIdsInFlatRange(libraryGrid.getPhotoAt, start, end);
          const nextIds = normalizeLivePhotoSelectionIds(rangeIds, resolvePhotoById);
          if (!similarFilter) void libraryGrid.ensureLoadedIndex(end);
          setSelectedIds(new Set(nextIds));
          setSelectionAnchorId(selectionId);
          publishSelection(nextIds, selectionId, flatIndex);
        } else {
          setSelectedIds(new Set([selectionId]));
          setSelectionAnchorId(selectionId);
          publishSelection([selectionId], selectionId, flatIndex);
        }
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
        return;
      }

      setSelectedIds(new Set([selectionId]));
      setSelectionAnchorId(selectionId);
      publishSelection([selectionId], selectionId, flatIndex);
    },
    [
      selectionAnchorId,
      similarFilter,
      visiblePhotoIds,
      resolvePreviewFlatIndex,
      libraryGrid.getPhotoAt,
      libraryGrid.ensureLoadedIndex,
      publishSelection,
      resolvePhotoById,
    ],
  );

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setSelectionAnchorId(null);
  }, []);

  const applySearchHubState = useCallback(
    (state: LibrarySearchState) => {
      setSimilarFilter(null);
      filters.applyLibrarySearchState(state);
      if (state.locationIds?.length === 1) {
        filters.setLocationFilter(state.locationIds[0]!);
        goToLibrary(state.locationIds[0], undefined);
      } else if (state.locationIds && state.locationIds.length > 1) {
        filters.setLocationFilter('all');
        goToLibrary('all', 'All');
      } else {
        goToLibrary(filters.locationFilter, filters.locationFilter === 'all' ? 'All' : undefined);
      }
    },
    [filters, goToLibrary],
  );

  const hasActiveLibraryFilters =
    isLibrarySearchActive(filters.librarySearchState) || similarFilter != null;

  const previewPhotoResolved = previewPhotoId ? resolvePhotoById(previewPhotoId) : undefined;
  const lastPreviewPhotoRef = useRef<PhotoSummary | undefined>(undefined);
  const previewDisplayPhotoRef = useRef<PhotoSummary | undefined>(undefined);
  if (previewPhotoResolved) lastPreviewPhotoRef.current = previewPhotoResolved;
  const previewPhotoFallback =
    previewPhotoResolved ??
    (previewPhotoId && lastPreviewPhotoRef.current?.id === previewPhotoId
      ? lastPreviewPhotoRef.current
      : undefined);
  if (previewPhotoFallback) {
    const prev = previewDisplayPhotoRef.current;
    if (
      !prev ||
      prev.id !== previewPhotoFallback.id ||
      photoDisplayRevision(prev) !== photoDisplayRevision(previewPhotoFallback)
    ) {
      previewDisplayPhotoRef.current = previewPhotoFallback;
    }
  } else if (!previewPhotoId) {
    previewDisplayPhotoRef.current = undefined;
  }
  const previewPhoto = previewDisplayPhotoRef.current ?? previewPhotoFallback;
  const previewIndex =
    previewFlatIndex != null && previewFlatIndex >= 0 && !similarFilter && !navScopeIds?.length
      ? previewFlatIndex
      : previewPhotoId
        ? browsePhotoIds.indexOf(previewPhotoId)
        : -1;
  const previewNavIds = previewIndex >= 0 ? browsePhotoIds : previewPhotoId ? [previewPhotoId] : [];
  const previewNavIndex = previewIndex >= 0 ? previewIndex : 0;
  const previewNavTotalComputed =
    !similarFilter && !navScopeIds?.length && previewFlatIndex != null
      ? libraryGrid.total
      : previewNavIds.length;
  const [previewNavTotal, setPreviewNavTotal] = useState(0);
  useEffect(() => {
    if (!previewPhotoId) {
      setPreviewNavTotal(0);
      return;
    }
    setPreviewNavTotal(previewNavTotalComputed);
  }, [previewPhotoId, previewNavIndex, previewFlatIndex, previewNavTotalComputed]);

  const similarDistances = useMemo(() => {
    if (!similarFilter) return undefined;
    return new Map(similarFilter.matchIds.map((m) => [m.id, m.distance]));
  }, [similarFilter]);

  return {
    ...filters,
    searchHub,
    libraryQueryOptions,
    libraryGrid,
    libraryQueryEnabled,
    catalogPending,
    catalogHasContent,
    sections,
    librarySortedIds,
    selectedIds,
    setSelectedIds,
    selectionAnchorId,
    similarFilter,
    setSimilarFilter,
    similarLoading,
    setSimilarLoading,
    similarDistances,
    previewPhotoId,
    setPreviewPhotoId,
    previewFlatIndex,
    setPreviewFlatIndex,
    previewPanelOpen,
    setPreviewPanelOpen,
    navScopeIds,
    setNavScopeIds,
    startSlideshow,
    setStartSlideshow,
    previewResize,
    previewPhoto,
    previewNavIndex,
    previewNavIds,
    previewNavTotal,
    visibleTotal,
    visiblePhotoIds,
    browsePhotoIds,
    resolvePhotoById,
    resolveSelectionId,
    lookupPhotosById,
    lookupLoading,
    filterViewerPhotoIds,
    handlePhotoSelect,
    clearSelection,
    publishSelection,
    syncPhotos,
    hasActiveLibraryFilters,
    applySearchHubState,
    handleEditorSaved,
    handlePhotoMetadataSaved,
    ensurePreviewPhotoAtIndex,
    resolvePreviewFlatIndex,
    syncPreviewToSelection,
    pendingLibraryGridRefresh,
    applyPendingLibraryGridRefresh,
    dismissPendingLibraryGridRefresh,
    removedFromLibraryRef,
    applyLibrarySyncDelta,
    libraryGridApplyRemove: libraryGrid.applyRemove,
    fromPhotosQueryOptions,
  };
}

export type LibrarySessionControllerResult = ReturnType<typeof useLibrarySessionController>;
