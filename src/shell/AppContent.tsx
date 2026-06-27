import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { isBrowser, isCompactLayout, supportsAiAnalysis, supportsLibraryAssistant, supportsMetadataEmbed, usesStackNavigation } from '../platform';
import {
  ToolShell,
  DuplicateWizard,
  OrganizeWizard,
  ImageRepairWizard,
  StraightenWizard,
  AnalyzeWizard,
  EmbedMetadataWizard,
  PhoneBackupExportWizard,
} from '@modules/tools';
import { AiHubPanel } from '@modules/people';
import { LibraryAssistantDrawer, AssistantFab } from '@modules/assistant';
import { EditorShell } from '@modules/editor';
import { PhoneBrowserRouteView, usePhoneBrowserNavigation, type PhoneBrowserState } from '@modules/phone';
import ViewLoading from '../components/ViewLoading';
import BackgroundTasksPanel from '../components/BackgroundTasksPanel';
import AppErrorBoundary from '../components/AppErrorBoundary';
import { useBackgroundTaskActions } from '../context/BackgroundTasks';
import { useOrchestrationPublish } from '../orchestration/OrchestrationProvider';
import { useCatalogRequestSync } from '../orchestration/useCatalogRequestSync';
import { isSubscriberSkipped } from '../orchestration/bypass';
import { useToast } from '../context/Toast';
import { useDeletePhotos } from '../hooks/useDeletePhotos';
import { prefetchMediaRange } from '../media/MediaPrefetch';
import { SearchHub, useLibrarySessionController } from '@modules/library';
import { fromPhotosQueryOptions } from '../shared/librarySearch';
import { useReviewStatsQuery, useInvalidateReviewStatsQuery, usePeopleQuery } from '../hooks/useDataQueries';
import { useRouteFocused } from '../hooks/useRouteFocused';
import AppBootstrap from './AppBootstrap';
import AppShell from './AppShell';
import { useAppBootstrap } from './AppBootstrapContext';
import { DEFAULT_SHELL_SETTINGS } from './shellSettings';
import { bootMark, bootMarkOnce } from '../shared/bootLog';
import { noteAppLoadBypassed, noteAppLoadMilestone, noteAppLoadSecondary } from './appLoadLog';
import { useStartupBypassEnabled } from '../hooks/useBypassToggles';
import { useCatalogReady } from '../hooks/useCatalogReady';
import { createBlankEditorPhoto, loadEditorFeatureStyles } from '../modules/editor';
import { isBackupLocation, isBackupPhoto } from '../backupPhotos';
import { locationDisplayName } from '../format';
import type {
  AssistantChatResponse,
  PhotoRecord,
  PhotoSummary,
  PhoneMessageLink,
  PhotosExportResult,
  PhotosQueryOptions,
  ReviewQueueStats,
} from '../shared/types';
import { DEFAULT_SIMILAR_THRESHOLD, DEFAULT_AI_SETTINGS } from '../shared/types';
import { isLibraryAssistantSearchEnabled } from '../shared/aiCapabilities';
import {
  buildAssistantScreenContext,
  resolveEffectiveSelectedPhotoIds,
  type AssistantContextInput,
} from '../shared/assistantContext';
import { describeExportTitle } from '../shared/describeExportTitle';
import { effectiveMediaKind } from '../shared/mediaKind';
import { requestPreviewDetails, updateLayoutPrefs } from '../shared/layoutPrefs';
import { filterHiddenLivePhotoCompanionIds, normalizeLivePhotoSelectionId, normalizeLivePhotoSelectionIds, primaryLivePhotoViewId, primaryLivePhotoForDisplay, expandLivePhotoAnalyzeIds } from '../shared/livePhotoView';
import { photoDisplayRevision } from '../shared/photoDisplayRevision';
import { resolveSlideshowScope } from '../shared/slideshow';
import type { PhotoGridHostActions } from '../shared/photoGridActions';
import { useGlobalFeedbackBridge } from '../hooks/useGlobalFeedbackBridge';
import { confirmAsync } from '../lib/globalFeedback';
import { useViewport } from '../hooks/useViewport';
import {
  navigateFromAction,
  navigateFromActionWithRetry,
  navigateLibrary,
  navigateToPhoneBrowser,
} from '../navigation/navigateFromAction';
import { getTaskViewNavAction } from '../navigation/taskViewNavigation';
import { contentNavigationRef, mobileNavigationRef } from '../navigation/navigationRef';
import {
  closeAssistantOverlay,
  registerAssistantOverlay,
  toggleAssistantOverlay,
  unregisterAssistantOverlay,
} from '../navigation/assistantOverlayRef';
import { shouldIgnoreAppShortcuts } from '../keyboard';
import { isMobileFirstLevelNavigation } from '../navigation/isMobileFirstLevelNavigation';
import { toolTitle } from './nav/descriptions';
import type { AiHubTab } from '@modules/people';
import NavBackButton from '../components/ui/NavBackButton';
import { useLocationManagement } from './useLocationManagement';
import { useAppOverlays } from './useAppOverlays';
import { deferSettingsRefetchOnLeaf } from './deferSettingsRefetch';
import { LibrarySessionProvider, type LibrarySessionValue } from '../context/LibrarySessionContext';
import { ViewerOrchestrationBridge } from '../orchestration/ViewerOrchestrationBridge';
import type { LightboxHandlers } from '../components/Lightbox';

const Lightbox = lazy(() => import('../components/Lightbox'));
const SendToFolderDialog = lazy(() => import('../components/SendToFolderDialog'));
const BackupUnlockDialog = lazy(() => import('../components/BackupUnlockDialog'));
const AddLocationDialog = lazy(() => import('../components/AddLocationDialog'));
const RemoveLocationDialog = lazy(() => import('../components/RemoveLocationDialog'));
const LocationContextMenu = lazy(() => import('../components/LocationContextMenu'));
const EditedPhotosPicker = lazy(() =>
  import('@modules/library').then((m) => ({ default: m.EditedPhotosPicker })),
);

function isDownloadableBackupPhoto(
  photo: PhotoSummary | undefined,
  locations: import('../shared/types').ManagedLocation[],
): boolean {
  return isBackupPhoto(photo, locations);
}

export default function AppContent() {
  return (
    <AppBootstrap>
      <AppContentInner />
    </AppBootstrap>
  );
}

function AppContentInner() {
  useEffect(() => {
    bootMarkOnce('renderer:app-content-ready');
    noteAppLoadSecondary('content-inner');
  }, []);

  useGlobalFeedbackBridge();
  const queryClient = useQueryClient();
  const {
    apiConnected,
    settingsEnabled,
    settings: settingsData,
    updateSettings,
    invalidateSettings,
    setSettings,
  } = useAppBootstrap();
  const settings = settingsData ?? DEFAULT_SHELL_SETTINGS;
  const aiSettingsSnapshot = JSON.stringify(settings.ai);
  const aiSettings = useMemo(
    () => ({ ...DEFAULT_AI_SETTINGS, ...settings.ai }),
    [aiSettingsSnapshot],
  );
  const { showError, showSuccess, showToast } = useToast();
  const {
    startAiAnalysis,
    startImageRepair,
    startImageStraighten,
    startMetadataEmbed,
    syncScanLocations,
  } = useBackgroundTaskActions();
  const { publish, registerHandlers } = useOrchestrationPublish();
  const requestCatalogSync = useCatalogRequestSync();
  const invalidateReviewStats = useInvalidateReviewStatsQuery();

  const libraryRouteFocused = useRouteFocused('Library');
  const peopleRouteFocused = useRouteFocused('People');

  const peopleLoadEnabled = useStartupBypassEnabled('people');
  const libraryPhotosLoadEnabled = useStartupBypassEnabled('libraryPhotos');
  const locationsLoadEnabled = useStartupBypassEnabled('locations');
  const catalogReady = useCatalogReady();

  const { data: reviewStats, isSuccess: reviewStatsSuccess } = useReviewStatsQuery(
    supportsAiAnalysis() && settingsEnabled && catalogReady && peopleLoadEnabled,
  );

  const reviewBadgeCount = reviewStats?.badgeCount ?? 0;

  const handleReviewBadgeChange = useCallback(
    (count: number) => {
      queryClient.setQueryData<ReviewQueueStats>(['reviewStats'], (prev) =>
        prev ? { ...prev, badgeCount: count } : prev,
      );
    },
    [queryClient],
  );

  const [apiBannerDismissed, setApiBannerDismissed] = useState(false);

  const reviewStatsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [phoneBrowser, setPhoneBrowser] = useState<PhoneBrowserState | null>(null);
  const [lightboxSlideshowSeconds, setLightboxSlideshowSeconds] = useState(3);
  const {
    lightboxPhotoId,
    lightboxHighlightFaceIds,
    setLightboxPhotoId,
    setLightboxHighlightFaceIds,
    editorPhoto,
    setEditorPhoto,
    sendToFolderIds,
    setSendToFolderIds,
    assistantOpen,
    setAssistantOpen,
    openAssistant,
    toggleAssistant,
  } = useAppOverlays();

  useEffect(() => {
    if (editorPhoto || lightboxPhotoId) {
      void loadEditorFeatureStyles();
    }
  }, [editorPhoto, lightboxPhotoId]);

  const [aiForceReanalyze, setAiForceReanalyze] = useState(false);
  const [exporting, setExporting] = useState(false);
  const { layout: viewportLayout, touchPrimary } = useViewport();
  const stackNavLayout = usesStackNavigation(viewportLayout);
  const compactLayout = isCompactLayout(viewportLayout);
  const showResizeHandles = viewportLayout === 'desktop';

  const [aiHubTab, setAiHubTab] = useState<AiHubTab>('people');
  const [selectedPersonId, setSelectedPersonId] = useState<string | undefined>();
  const [personDetailSelectedIds, setPersonDetailSelectedIds] = useState<string[]>([]);
  const [contentNavLeafId, setContentNavLeafId] = useState<string | null>(null);
  const contentNavLeafIdRef = useRef<string | null>(null);
  contentNavLeafIdRef.current = contentNavLeafId;
  const settingsStaleRef = useRef(false);
  const closeAssistant = useCallback(() => setAssistantOpen(false), [setAssistantOpen]);

  const clearPersonDetailSelection = useCallback(() => {
    setPersonDetailSelectedIds((prev) => (prev.length === 0 ? prev : []));
  }, []);

  useEffect(() => {
    if (contentNavLeafId !== 'people') {
      clearPersonDetailSelection();
    }
  }, [contentNavLeafId, clearPersonDetailSelection]);

  useEffect(() => {
    if (contentNavLeafId?.startsWith('settings:')) return;
    if (!settingsStaleRef.current) return;
    settingsStaleRef.current = false;
    invalidateSettings();
  }, [contentNavLeafId, invalidateSettings]);

  useEffect(() => {
    clearPersonDetailSelection();
  }, [selectedPersonId, clearPersonDetailSelection]);
  const [resumeTaskId, setResumeTaskId] = useState<string | null>(null);
  const [phoneBackupExportInitialScope, setPhoneBackupExportInitialScope] = useState<string[] | undefined>();
  const clearResumeTask = useCallback(() => setResumeTaskId(null), []);

  const libraryAssistantAccessible = useMemo(
    () => supportsLibraryAssistant() && isLibraryAssistantSearchEnabled(settings.ai),
    [settings.ai],
  );

  const assistantOpenRef = useRef(false);
  assistantOpenRef.current = assistantOpen;
  const libraryAssistantAccessibleRef = useRef(libraryAssistantAccessible);
  libraryAssistantAccessibleRef.current = libraryAssistantAccessible;

  useEffect(() => {
    if (!supportsLibraryAssistant()) return undefined;
    registerAssistantOverlay({
      open: openAssistant,
      close: () => setAssistantOpen(false),
      toggle: toggleAssistant,
      isOpen: () => assistantOpenRef.current,
      canOpen: () => libraryAssistantAccessibleRef.current,
    });
    return () => unregisterAssistantOverlay();
  }, [openAssistant, setAssistantOpen, toggleAssistant]);

  useEffect(() => {
    if (!libraryAssistantAccessible && assistantOpen) {
      setAssistantOpen(false);
    }
  }, [libraryAssistantAccessible, assistantOpen]);

  useEffect(() => {
    if (!supportsLibraryAssistant()) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (shouldIgnoreAppShortcuts(e)) return;
      if ((e.ctrlKey || e.metaKey) && e.key === '/') {
        e.preventDefault();
        toggleAssistantOverlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const goToLibrary = useCallback(
    (locationId: 'all' | string = 'all', title?: string) => {
      navigateLibrary(locationId, title, stackNavLayout);
    },
    [stackNavLayout],
  );

  const goToPeople = useCallback(
    (tab: 'people' | 'analyze' | 'review' = 'people', personId?: string) => {
      const params = { tab, personId };
      if (stackNavLayout && mobileNavigationRef.isReady()) {
        mobileNavigationRef.navigate('People', params);
      } else if (contentNavigationRef.isReady()) {
        contentNavigationRef.navigate('People', params);
      }
    },
    [stackNavLayout],
  );

  const handleViewTask = useCallback(
    (task: import('../shared/types').BackgroundTask) => {
      const action = getTaskViewNavAction(task, settings?.locations ?? []);
      if (!action) return;
      if (action.type === 'tool') {
        setResumeTaskId(task.id);
      }
      navigateFromActionWithRetry(action, { stackNavLayout });
    },
    [stackNavLayout, settings?.locations],
  );

  const locations = settings?.locations ?? [];
  const unlockedBackupCount = useMemo(
    () => locations.filter((loc) => isBackupLocation(loc) && !loc.backupMeta?.locked).length,
    [locations],
  );

  const reviewStatsReadyLoggedRef = useRef(false);
  useEffect(() => {
    if (!peopleLoadEnabled) {
      if (!reviewStatsReadyLoggedRef.current) {
        reviewStatsReadyLoggedRef.current = true;
        bootMarkOnce('renderer:review-stats-ready', { bypassed: true });
        noteAppLoadSecondary('review-stats', { bypassed: true });
      }
      return;
    }
    if (!reviewStatsSuccess || reviewStatsReadyLoggedRef.current) return;
    reviewStatsReadyLoggedRef.current = true;
    bootMark('renderer:review-stats-ready', { badgeCount: reviewStats?.badgeCount ?? 0 });
    noteAppLoadSecondary('review-stats', { badgeCount: reviewStats?.badgeCount ?? 0 });
  }, [peopleLoadEnabled, reviewStatsSuccess, reviewStats?.badgeCount]);

  const locationsSyncLoggedRef = useRef(false);
  useEffect(() => {
    if (!locationsLoadEnabled) {
      if (!locationsSyncLoggedRef.current) {
        locationsSyncLoggedRef.current = true;
        bootMarkOnce('renderer:locations-sync-start', { bypassed: true });
        noteAppLoadSecondary('locations', { bypassed: true });
      }
      return;
    }
    if (!locationsSyncLoggedRef.current) {
      locationsSyncLoggedRef.current = true;
      bootMark('renderer:locations-sync-start', { count: settings.locations.length });
      noteAppLoadSecondary('locations', { count: settings.locations.length });
    }
    syncScanLocations(settings.locations);
  }, [settings.locations, syncScanLocations, locationsLoadEnabled]);

  const scheduleReviewStatsInvalidation = useCallback(() => {
    if (isSubscriberSkipped('reviewStats')) return;
    if (reviewStatsTimerRef.current) clearTimeout(reviewStatsTimerRef.current);
    reviewStatsTimerRef.current = setTimeout(() => {
      reviewStatsTimerRef.current = null;
      invalidateReviewStats();
    }, 500);
  }, [invalidateReviewStats]);

  const hideLivePhotoCompanions = settings.hideLivePhotoCompanions !== false;

  const {
    sortMode,
    setSortMode,
    groupBy,
    setGroupBy,
    kindFilter,
    setKindFilter,
    locationFilter,
    setLocationFilter,
    backupSourceFilter,
    setBackupSourceFilter,
    personFilters,
    setPersonFilters,
    setPersonFilter,
    addPersonFilter,
    removePersonFilter,
    personMatch,
    setPersonMatch,
    tagFilters,
    setTagFilters,
    setTagFilter,
    addTagFilter,
    removeTagFilter,
    hasFacesFilter,
    setHasFacesFilter,
    nsfwOnlyFilter,
    setNsfwOnlyFilter,
    personFilter,
    tagFilter,
    searchQuery,
    setSearchQuery,
    resultLimit,
    setResultLimit,
    setRecencyIntent,
    dateFromMs,
    setDateFromMs,
    dateToMs,
    setDateToMs,
    libraryViewMode,
    handleLibraryViewMode,
    showMapView,
    setShowMapView,
    placeIds,
    setPlaceIds,
    placeSearch,
    setPlaceSearch,
    hasGeoFilter,
    setHasGeoFilter,
    geoBounds,
    setGeoBounds,
    librarySearchState,
    applyLibrarySearchState,
    mergeLibrarySearchPatch,
    clearAllLibraryFilters,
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
    syncPhotos,
    hasActiveLibraryFilters,
    applySearchHubState,
    ensurePreviewPhotoAtIndex,
    resolvePreviewFlatIndex,
    pendingLibraryGridRefresh,
    applyPendingLibraryGridRefresh,
    dismissPendingLibraryGridRefresh,
    removedFromLibraryRef,
    libraryGridApplyRemove,
    fromPhotosQueryOptions,
  } = useLibrarySessionController({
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
  });

  const { data: people = [], isSuccess: peopleSuccess } = usePeopleQuery({
    enabled:
      peopleLoadEnabled &&
      (peopleRouteFocused || personFilters.length > 0 || searchHub.open),
  });

  const peopleReadyLoggedRef = useRef(false);
  useEffect(() => {
    if (!peopleLoadEnabled) {
      if (!peopleReadyLoggedRef.current) {
        peopleReadyLoggedRef.current = true;
        bootMarkOnce('renderer:people-ready', { bypassed: true });
        noteAppLoadSecondary('people', { bypassed: true });
      }
      return;
    }
    if (!peopleSuccess || peopleReadyLoggedRef.current) return;
    peopleReadyLoggedRef.current = true;
    bootMark('renderer:people-ready', { count: people.length });
    noteAppLoadSecondary('people', { count: people.length });
  }, [peopleLoadEnabled, peopleSuccess, people.length]);

  const locationMgmt = useLocationManagement({
    locations,
    locationFilter,
    setLocationFilter,
    onNavigateLibrary: () => goToLibrary('all', 'All'),
    requestCatalogSync,
    setSettings,
    updateSettings,
    onRemoveError: showError,
  });

  const openPhoneFrame = useCallback(
    (state: PhoneBrowserState) => {
      const params = {
        locationId: state.location.id,
        category: state.category,
        chatId: state.chatId,
        itemId: state.itemId,
        highlightMessageId: state.highlightMessageId,
        title: locationDisplayName(state.location),
      };
      navigateToPhoneBrowser(params);
      if (stackNavLayout && mobileNavigationRef.isReady()) {
        mobileNavigationRef.navigate('PhoneBrowser', params);
      }
    },
    [stackNavLayout],
  );

  const closePhoneFrame = useCallback(() => {
    if (contentNavigationRef.isReady() && contentNavigationRef.canGoBack()) {
      contentNavigationRef.goBack();
    } else if (stackNavLayout && mobileNavigationRef.isReady() && mobileNavigationRef.canGoBack()) {
      mobileNavigationRef.goBack();
    } else {
      goToLibrary(locationFilter);
    }
  }, [goToLibrary, locationFilter, stackNavLayout]);

  const { openPhoneBrowser, closePhoneBrowser } = usePhoneBrowserNavigation(
    !!phoneBrowser,
    phoneBrowser,
    locations,
    openPhoneFrame,
    closePhoneFrame,
    setPhoneBrowser,
  );

  const phoneBrowserDrilledIn = !!(
    phoneBrowser &&
    (phoneBrowser.chatId != null || phoneBrowser.itemId != null)
  );
  const personDrilledIn = stackNavLayout && !!selectedPersonId;

  const patchPhoneBrowser = useCallback(
    (
      patch: Partial<
        Pick<PhoneBrowserState, 'category' | 'chatId' | 'itemId' | 'highlightMessageId' | 'drillTitle'>
      >,
    ) => {
      setPhoneBrowser((prev) => {
        if (!prev) return prev;
        const next: PhoneBrowserState = { ...prev, ...patch };
        const params = {
          locationId: next.location.id,
          category: next.category,
          chatId: next.chatId,
          itemId: next.itemId,
          highlightMessageId: next.highlightMessageId,
          title: next.drillTitle ?? locationDisplayName(next.location),
        };
        if (stackNavLayout && mobileNavigationRef.isReady()) {
          mobileNavigationRef.navigate('PhoneBrowser', params);
        } else if (contentNavigationRef.isReady()) {
          contentNavigationRef.navigate('PhoneBrowser', params);
        }
        return next;
      });
    },
    [stackNavLayout],
  );

  const clearPhoneBrowserDrill = useCallback(() => {
    patchPhoneBrowser({
      chatId: undefined,
      itemId: undefined,
      highlightMessageId: undefined,
      drillTitle: undefined,
    });
  }, [patchPhoneBrowser]);

  const onNavBackHandler = useCallback(() => {
    if (phoneBrowserDrilledIn) {
      clearPhoneBrowserDrill();
      return;
    }
    if (phoneBrowser) {
      closePhoneBrowser();
      return;
    }
    if (personDrilledIn) {
      setSelectedPersonId(undefined);
      if (stackNavLayout && mobileNavigationRef.isReady()) {
        mobileNavigationRef.navigate('People', { tab: aiHubTab, personId: undefined });
      }
      return;
    }
    if (
      stackNavLayout &&
      mobileNavigationRef.isReady() &&
      mobileNavigationRef.canGoBack() &&
      !isMobileFirstLevelNavigation()
    ) {
      mobileNavigationRef.goBack();
      return;
    }
    if (contentNavigationRef.isReady() && contentNavigationRef.canGoBack()) {
      contentNavigationRef.goBack();
    }
  }, [
    phoneBrowserDrilledIn,
    clearPhoneBrowserDrill,
    phoneBrowser,
    closePhoneBrowser,
    personDrilledIn,
    stackNavLayout,
    aiHubTab,
  ]);

  const canGoBackNav =
    phoneBrowserDrilledIn ||
    !!phoneBrowser ||
    personDrilledIn ||
    (stackNavLayout &&
      mobileNavigationRef.isReady() &&
      mobileNavigationRef.canGoBack() &&
      !isMobileFirstLevelNavigation()) ||
    (!stackNavLayout && contentNavigationRef.isReady() && contentNavigationRef.canGoBack());

  const libraryPhotosBypassLoggedRef = useRef(false);
  useEffect(() => {
    if (libraryPhotosLoadEnabled || libraryPhotosBypassLoggedRef.current) return;
    libraryPhotosBypassLoggedRef.current = true;
    bootMark('renderer:library-photos-ready', { bypassed: true });
    noteAppLoadBypassed('libraryPhotos');
  }, [libraryPhotosLoadEnabled]);

  useEffect(() => {
    if (!lightboxPhotoId || similarFilter) return;
    const idx = browsePhotoIds.indexOf(lightboxPhotoId);
    if (idx < 0) return;
    void libraryGrid.ensureLoadedIndex(idx);
    prefetchMediaRange(browsePhotoIds, idx, 3, resolvePhotoById);
  }, [lightboxPhotoId, similarFilter, browsePhotoIds, libraryGrid.ensureLoadedIndex, resolvePhotoById]);

  const orderPhotoIds = useCallback(
    (ids: string[]) => {
      const scope = new Set(ids);
      return visiblePhotoIds.filter((id) => scope.has(id));
    },
    [visiblePhotoIds],
  );

  const startSlideshowFullscreen = useCallback(
    (startAtId: string, scopedIds: string[], slideshowSeconds = 3) => {
      const scopeIds = filterHiddenLivePhotoCompanionIds(
        scopedIds,
        resolvePhotoById,
        hideLivePhotoCompanions,
      );
      if (scopeIds.length < 2) return;
      const viewStartId =
        primaryLivePhotoViewId(resolvePhotoById(startAtId), resolvePhotoById) ?? startAtId;
      const startId = scopeIds.includes(viewStartId) ? viewStartId : scopeIds[0];
      setNavScopeIds(scopeIds);
      setPreviewPhotoId(startId);
      setLightboxSlideshowSeconds(slideshowSeconds);
      setLightboxPhotoId(startId);
      setStartSlideshow(true);
    },
    [resolvePhotoById, hideLivePhotoCompanions, setNavScopeIds, setPreviewPhotoId, setLightboxPhotoId, setStartSlideshow],
  );

  const startSlideshowFromContext = useCallback(
    (scopedIds: string[], startAtId: string) => {
      const { startId, scopeIds } = resolveSlideshowScope(
        startAtId,
        visiblePhotoIds,
        scopedIds,
        selectedIds.size,
        selectedIds.size > 1 ? orderPhotoIds : undefined,
      );
      startSlideshowFullscreen(startId, scopeIds);
    },
    [selectedIds.size, orderPhotoIds, visiblePhotoIds, startSlideshowFullscreen],
  );

  const closePreview = useCallback(() => {
    setPreviewPanelOpen(false);
    if (!lightboxPhotoId) {
      setNavScopeIds(null);
      setStartSlideshow(false);
    }
    updateLayoutPrefs({ previewPanelOpen: false });
  }, [lightboxPhotoId, setPreviewPanelOpen, setNavScopeIds, setStartSlideshow]);

  const openPreview = useCallback((photoId: string, flatIndex?: number) => {
    const photo = resolvePhotoById(photoId);
    const viewId = primaryLivePhotoViewId(photo, resolvePhotoById) ?? photoId;
    setPreviewPhotoId(viewId);
    if (flatIndex != null && flatIndex >= 0) setPreviewFlatIndex(flatIndex);
    setPreviewPanelOpen(true);
    updateLayoutPrefs({ previewPanelOpen: true });
  }, [resolvePhotoById, setPreviewPhotoId, setPreviewFlatIndex, setPreviewPanelOpen]);

  const handleOpenPreview = useCallback(
    (photoId: string, flatIndex?: number) => {
      const idx = resolvePreviewFlatIndex(photoId, flatIndex);
      openPreview(photoId, idx >= 0 ? idx : flatIndex);
      if (idx >= 0) ensurePreviewPhotoAtIndex(photoId, idx);
    },
    [openPreview, resolvePreviewFlatIndex, ensurePreviewPhotoAtIndex],
  );

  const openPreviewMetadata = useCallback(
    (photoId: string) => {
      requestPreviewDetails('edit');
      openPreview(photoId);
    },
    [openPreview],
  );

  const handleOpenPreviewMetadata = useCallback(
    (photoId: string, flatIndex?: number) => {
      openPreviewMetadata(photoId);
      const idx = resolvePreviewFlatIndex(photoId, flatIndex);
      if (idx >= 0) ensurePreviewPhotoAtIndex(photoId, idx);
    },
    [openPreviewMetadata, resolvePreviewFlatIndex, ensurePreviewPhotoAtIndex],
  );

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

  const handleTogglePreviewPanel = useCallback(() => {
    if (!previewPanelOpen) {
      const photoId =
        previewPhotoId ??
        selectionAnchorId ??
        (selectedIds.size > 0 ? [...selectedIds][0] : null);
      togglePreviewPanel();
      if (photoId) {
        const idx = resolvePreviewFlatIndex(photoId);
        if (idx >= 0) ensurePreviewPhotoAtIndex(photoId, idx);
      }
      return;
    }
    togglePreviewPanel();
  }, [
    previewPanelOpen,
    previewPhotoId,
    selectionAnchorId,
    selectedIds,
    togglePreviewPanel,
    resolvePreviewFlatIndex,
    ensurePreviewPhotoAtIndex,
  ]);

  const handlePreviewNavigate = useCallback(
    (photoId: string) => {
      const photo = resolvePhotoById(photoId);
      const viewId = primaryLivePhotoViewId(photo, resolvePhotoById) ?? photoId;
      setPreviewPhotoId(viewId);
      if (similarFilter || navScopeIds?.length) return;
      const idx = resolvePreviewFlatIndex(viewId);
      if (idx >= 0) {
        setPreviewFlatIndex(idx);
        ensurePreviewPhotoAtIndex(viewId, idx);
      }
    },
    [similarFilter, navScopeIds, resolvePreviewFlatIndex, ensurePreviewPhotoAtIndex, resolvePhotoById],
  );

  const openFullscreenFromPreview = useCallback((photoId: string) => {
    const viewId = primaryLivePhotoViewId(resolvePhotoById(photoId), resolvePhotoById) ?? photoId;
    setLightboxPhotoId(viewId);
  }, [resolvePhotoById]);

  const closeLightbox = useCallback(() => {
    setLightboxPhotoId(null);
    setLightboxHighlightFaceIds(undefined);
    setNavScopeIds(null);
    setStartSlideshow(false);
  }, [setLightboxPhotoId, setLightboxHighlightFaceIds]);

  const openContextPhoto = useCallback(
    (
      photoId: string,
      opts?: { highlightFaceIds?: string[]; scopePhotoIds?: string[] },
    ) => {
      const viewId =
        primaryLivePhotoViewId(resolvePhotoById(photoId), resolvePhotoById) ?? photoId;
      if (opts?.scopePhotoIds?.length) {
        setNavScopeIds(filterViewerPhotoIds(opts.scopePhotoIds));
      }
      setLightboxHighlightFaceIds(opts?.highlightFaceIds);
      setLightboxPhotoId(viewId);
      setPreviewPhotoId(viewId);
    },
    [resolvePhotoById, filterViewerPhotoIds, setLightboxHighlightFaceIds, setLightboxPhotoId],
  );

  useEffect(() => {
    if (lookupLoading) return;
    const sortedIds = librarySortedIds;
    if (previewPhotoId) {
      const previewPhoto = resolvePhotoById(previewPhotoId);
      const previewViewId =
        primaryLivePhotoViewId(previewPhoto, resolvePhotoById) ?? previewPhotoId;
      if (previewViewId !== previewPhotoId) {
        setPreviewPhotoId(previewViewId);
        const idx = sortedIds.indexOf(previewViewId);
        if (idx >= 0) void libraryGrid.ensureLoadedIndex(idx);
        return;
      }
      if (!previewPhoto) {
        const idx = sortedIds.indexOf(previewPhotoId);
        if (idx >= 0) {
          void libraryGrid.ensureLoadedIndex(idx);
        } else {
          setPreviewPhotoId(null);
        }
      }
    }
    if (!lightboxPhotoId) return;
    const photo = resolvePhotoById(lightboxPhotoId);
    const lightboxViewId = primaryLivePhotoViewId(photo, resolvePhotoById) ?? lightboxPhotoId;
    if (lightboxViewId !== lightboxPhotoId) {
      setLightboxPhotoId(lightboxViewId);
      const idx = sortedIds.indexOf(lightboxViewId);
      if (idx >= 0) void libraryGrid.ensureLoadedIndex(idx);
      return;
    }
    if (!photo) {
      const idx = sortedIds.indexOf(lightboxPhotoId);
      if (idx >= 0) {
        void libraryGrid.ensureLoadedIndex(idx);
      } else {
        setLightboxPhotoId(null);
      }
    }
  }, [
    previewPhotoId,
    lightboxPhotoId,
    resolvePhotoById,
    lookupLoading,
    setLightboxPhotoId,
    libraryGrid.ensureLoadedIndex,
    librarySortedIds,
  ]);

  useEffect(() => {
    if (lookupLoading) return;
    const removed = removedFromLibraryRef.current;
    if (removed.size === 0) return;
    setSelectedIds((prev) => {
      const next = new Set([...prev].filter((id) => !removed.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [lookupPhotosById, lookupLoading, setSelectedIds]);

  useEffect(() => {
    return registerHandlers({
      invalidateSettings: () => {
        if (deferSettingsRefetchOnLeaf(contentNavLeafIdRef.current)) {
          settingsStaleRef.current = true;
          return;
        }
        invalidateSettings();
      },
    });
  }, [registerHandlers, invalidateSettings]);

  useEffect(
    () => () => {
      if (reviewStatsTimerRef.current) clearTimeout(reviewStatsTimerRef.current);
    },
    [],
  );

  const activeLocation = locationFilter === 'all' ? null : locations.find((l) => l.id === locationFilter);
  const showBackupSourceFilter = !!activeLocation && isBackupLocation(activeLocation);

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
      if (!isBackupPhoto(resolvePhotoById(id), locations)) return true;
    }
    return false;
  }, [selectedIds, resolvePhotoById, locations]);

  const clearSimilarFilter = useCallback(() => setSimilarFilter(null), []);

  const showSimilar = useCallback(
    async (photo: PhotoSummary, opts?: { keepViewer?: boolean }) => {
      const display = primaryLivePhotoForDisplay(photo, resolvePhotoById) ?? photo;
      if (effectiveMediaKind(display) !== 'photo' || similarLoading) return;
      setSimilarLoading(true);
      try {
        const locationIds =
          locationFilter === 'all'
            ? (settings?.locations.map((l) => l.id) ?? [])
            : [locationFilter];
        const result = await api.findSimilar(display.id, {
          threshold: DEFAULT_SIMILAR_THRESHOLD,
          locationIds,
          excludeExact: true,
        });
        const anchor = resolvePhotoById(result.anchorId);
        const similarIds = [result.anchorId, ...result.matches.map((m) => m.id)];
        setSimilarFilter({
          anchorId: result.anchorId,
          anchorName: anchor?.name ?? display.name,
          matchIds: result.matches,
        });
        setNavScopeIds(similarIds);
        goToLibrary(locationFilter);
        if (!opts?.keepViewer) {
          setLightboxPhotoId(null);
          setPreviewPhotoId(result.anchorId);
        }
      } finally {
        setSimilarLoading(false);
      }
    },
    [locationFilter, settings?.locations, similarLoading, resolvePhotoById, goToLibrary],
  );

  const filterByPersonName = useCallback(
    async (name: string) => {
      const people = await api.listPeople();
      const person = people.find((p) => p.name === name);
      if (person) {
        setPersonFilter(person.id);
        goToLibrary(locationFilter);
      }
    },
    [setPersonFilter, goToLibrary, locationFilter],
  );

  const filterBySceneTag = useCallback(
    (tag: string) => {
      setTagFilter(tag);
      goToLibrary(locationFilter);
    },
    [setTagFilter, goToLibrary, locationFilter],
  );

  const applyAssistantFilters = useCallback(
    (filters: Partial<import('../shared/types').PhotosQueryOptions>, _count?: number, suggestedSimilar?: import('../shared/types').AssistantChatResponse['suggestedSimilar']) => {
      closeAssistantOverlay();
      applyLibrarySearchState(fromPhotosQueryOptions(filters as import('../shared/types').PhotosQueryOptions));
      if (filters.groupBy) setGroupBy(filters.groupBy);
      if (filters.limit) {
        setResultLimit(filters.limit);
        setRecencyIntent(true);
      }
      if (filters.backupSource && filters.backupSource !== 'all') {
        setBackupSourceFilter(filters.backupSource);
      }
      if (filters.sort) setSortMode(filters.sort);
      if (filters.kind && filters.kind !== 'all') {
        setKindFilter(filters.kind);
      } else if (filters.kind === 'all') {
        setKindFilter('all');
      }
      if (suggestedSimilar) {
        setSimilarFilter({
          anchorId: suggestedSimilar.anchorId,
          anchorName: suggestedSimilar.anchorName,
          matchIds: suggestedSimilar.matchIds,
        });
      }
      if (filters.locationIds?.length === 1) {
        setLocationFilter(filters.locationIds[0]!);
        goToLibrary(filters.locationIds[0], undefined);
      } else if (filters.locationIds && filters.locationIds.length > 1) {
        setLocationFilter('all');
        goToLibrary('all', 'All');
      } else {
        goToLibrary(locationFilter, locationFilter === 'all' ? 'All' : undefined);
      }
    },
    [
      applyLibrarySearchState,
      setGroupBy,
      setResultLimit,
      setRecencyIntent,
      setBackupSourceFilter,
      setSortMode,
      setKindFilter,
      setLocationFilter,
      setSimilarFilter,
      goToLibrary,
      locationFilter,
    ],
  );

  const assistantContextInput = useMemo((): AssistantContextInput => {
    return {
      contentNavLeafId,
      locationFilter,
      locations,
      librarySearchState,
      personFilters,
      personMatch,
      tagFilters,
      hasFacesFilter,
      nsfwOnlyFilter,
      kindFilter,
      dateFromMs,
      dateToMs,
      selectedIds,
      personDetailSelectedIds,
      previewPhotoId,
      lightboxPhotoId,
      editorPhotoId: editorPhoto?.id ?? null,
      similarFilter,
      aiHubTab,
      selectedPersonId,
      people,
      phoneBrowser: phoneBrowser
        ? {
            location: phoneBrowser.location,
            category: phoneBrowser.category,
            chatId: phoneBrowser.chatId,
            itemId: phoneBrowser.itemId,
          }
        : null,
      getPhotoName: (id) => resolvePhotoById(id)?.name,
    };
  }, [
    contentNavLeafId,
    locationFilter,
    locations,
    librarySearchState,
    personFilters,
    personMatch,
    tagFilters,
    hasFacesFilter,
    nsfwOnlyFilter,
    kindFilter,
    dateFromMs,
    dateToMs,
    selectedIds,
    personDetailSelectedIds,
    previewPhotoId,
    lightboxPhotoId,
    editorPhoto?.id,
    similarFilter,
    aiHubTab,
    selectedPersonId,
    people,
    phoneBrowser,
    resolvePhotoById,
  ]);

  const effectiveSelectedPhotoIds = useMemo(
    () => resolveEffectiveSelectedPhotoIds(assistantContextInput),
    [assistantContextInput],
  );

  const getAssistantContext = useCallback(
    () => buildAssistantScreenContext(assistantContextInput),
    [assistantContextInput],
  );

  const openMessageFromPhoto = useCallback(
    (link: PhoneMessageLink) => {
      const loc = locations.find((l) => l.id === link.locationId);
      if (!loc || link.needsRescan) return;
      openPhoneBrowser(loc, {
        category: 'messages',
        chatId: link.chatId,
        highlightMessageId: link.messageId,
      });
    },
    [locations, openPhoneBrowser],
  );

  const downloadBackupPhotos = useCallback(
    async (photoIds: string[]) => {
      const ids = photoIds.filter((id) =>
        isDownloadableBackupPhoto(resolvePhotoById(id), locations),
      );
      if (ids.length === 0) return;
      try {
        const result = await api.downloadBackupPhotos(ids);
        if (result.failed.length > 0) {
          showToast(
            `Downloaded ${result.saved.length} item(s). ${result.failed.length} failed: ${result.failed.map((f) => f.error).join('; ')}`,
            'error',
          );
        } else if (result.saved.length > 0) {
          showSuccess(`Downloaded ${result.saved.length} item(s).`);
        }
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
    },
    [resolvePhotoById, locations, showToast, showSuccess, showError],
  );

  const openPhoneBackupExportWizard = useCallback(
    (location?: import('../shared/types').ManagedLocation) => {
      setPhoneBackupExportInitialScope(location ? [location.id] : undefined);
      const action = { type: 'tool' as const, tool: 'phone-backup-export' as const };
      if (stackNavLayout && mobileNavigationRef.isReady()) {
        navigateFromAction(mobileNavigationRef as never, action);
      } else if (contentNavigationRef.isReady()) {
        navigateFromAction(contentNavigationRef as never, action, { desktop: true });
      }
    },
    [stackNavLayout],
  );

  const isLocationActive = useCallback(
    (loc: import('../shared/types').ManagedLocation) =>
      locationFilter === loc.id || phoneBrowser?.location.id === loc.id,
    [locationFilter, phoneBrowser?.location.id],
  );

  const openSendToFolder = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setSendToFolderIds(ids);
  }, []);

  const analyzePhotos = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const expanded = expandLivePhotoAnalyzeIds(ids, resolvePhotoById);
      const targetIds = expanded.length > 0 ? expanded : ids;
      startAiAnalysis({ photoIds: targetIds, force: true }, () => {
        invalidateReviewStats();
      });
    },
    [startAiAnalysis, invalidateReviewStats, resolvePhotoById],
  );

  const repairPhoto = useCallback(
    (photoId: string) => {
      const displayId = normalizeLivePhotoSelectionId(
        resolvePhotoById(photoId),
        photoId,
        resolvePhotoById,
      );
      startImageRepair({ photoIds: [displayId], force: true });
    },
    [startImageRepair, resolvePhotoById],
  );

  const straightenPhotos = useCallback(
    (photoIds: string[]) => {
      if (photoIds.length === 0) return;
      const displayIds = normalizeLivePhotoSelectionIds(photoIds, resolvePhotoById);
      if (displayIds.length === 1) {
        void api.straightenPhoto(displayIds[0]!).then((result) => {
          if (result.ok) {
            showSuccess(
              result.warning ? `Photo straightened (${result.warning})` : 'Photo straightened',
            );
          } else if (result.reason === 'already_upright') {
            showToast('Already upright');
          } else if (result.reason === 'ambiguous') {
            showToast('Could not determine orientation');
          } else if (result.reason) {
            showToast(`Skipped: ${result.reason.replaceAll('_', ' ')}`);
          }
        }).catch((err) => {
          showError(String(err instanceof Error ? err.message : err));
        });
        return;
      }
      startImageStraighten({ photoIds: displayIds });
    },
    [startImageStraighten, showSuccess, showToast, showError, resolvePhotoById],
  );

  const restoreStraightenPhoto = useCallback(
    async (photoId: string): Promise<boolean> => {
      const displayId = normalizeLivePhotoSelectionId(
        resolvePhotoById(photoId),
        photoId,
        resolvePhotoById,
      );
      const ok = await confirmAsync({
        message: 'Restore the original file from backup? The straightened version will be discarded.',
        destructive: true,
      });
      if (!ok) return false;
      try {
        const result = await api.restoreStraightenBackup(displayId);
        if (result.ok) {
          showSuccess('Original photo restored');
          return true;
        }
        if (result.reason === 'no_backup') {
          showToast('No straighten backup found for this photo');
        } else if (result.reason) {
          showToast(`Could not restore: ${result.reason.replaceAll('_', ' ')}`);
        }
        return false;
      } catch (err) {
        showError(String(err instanceof Error ? err.message : err));
        return false;
      }
    },
    [showSuccess, showToast, showError, resolvePhotoById],
  );

  const handlePhotosRemoved = useCallback(
    (ids: string[]) => {
      for (const id of ids) removedFromLibraryRef.current.add(id);
      void libraryGridApplyRemove(ids);
      clearSelection();
      if (previewPhotoId && ids.includes(previewPhotoId)) setPreviewPhotoId(null);
      if (lightboxPhotoId && ids.includes(lightboxPhotoId)) setLightboxPhotoId(null);
      setSimilarFilter((prev) => {
        if (!prev) return prev;
        const removed = new Set(ids);
        if (removed.has(prev.anchorId)) return null;
        const matchIds = prev.matchIds.filter((m) => !removed.has(m.id));
        if (matchIds.length === prev.matchIds.length) return prev;
        return { ...prev, matchIds };
      });
    },
    [libraryGridApplyRemove, clearSelection, previewPhotoId, lightboxPhotoId, setPreviewPhotoId, setLightboxPhotoId],
  );

  const deletePhotos = useDeletePhotos({ onRemoved: handlePhotosRemoved });

  const openEditor = useCallback(async (photo: PhotoSummary) => {
    const display = primaryLivePhotoForDisplay(photo, resolvePhotoById) ?? photo;
    try {
      const full = await api.getPhoto(display.id);
      setEditorPhoto(full ?? ({ ...display, path: '' } as PhotoRecord));
    } catch {
      setEditorPhoto({ ...display, path: '' } as PhotoRecord);
    }
  }, [resolvePhotoById]);

  const openBlankEditor = useCallback(() => {
    setPreviewPhotoId(null);
    setEditorPhoto(createBlankEditorPhoto());
  }, [setPreviewPhotoId, setEditorPhoto]);

  const deleteSelectedPhotos = useCallback(
    (ids: string[]) => {
      const deletable = ids.filter((id) => !isBackupPhoto(resolvePhotoById(id), locations));
      const photos = deletable
        .map((id) => resolvePhotoById(id))
        .filter((photo): photo is PhotoSummary => !!photo);
      if (deletable.length > 0) deletePhotos(deletable, photos);
    },
    [resolvePhotoById, locations, deletePhotos],
  );

  const hasLibraryContent = catalogHasContent;

  const sendToFolderPhotos = useMemo(() => {
    if (!sendToFolderIds) return [];
    return sendToFolderIds
      .map((id) => resolvePhotoById(id))
      .filter((p): p is PhotoSummary => !!p);
  }, [resolvePhotoById, sendToFolderIds]);

  const personFilterLabels = useMemo(
    () =>
      personFilters.map((id) => ({
        id,
        name: people.find((p) => p.id === id)?.name ?? 'Person',
      })),
    [personFilters, people],
  );

  const reportExportResult = useCallback(
    (result: PhotosExportResult) => {
      if (!result.rootDir) {
        showToast('Export cancelled.');
        return;
      }
      const errorLine =
        result.errors.length > 0 ? ` ${result.errors.length} photo(s) failed.` : '';
      if (result.photos.failed > 0) {
        showError(`Exported ${result.photos.saved} photo(s) to ${result.rootDir}.${errorLine}`);
      } else {
        showSuccess(
          `Exported ${result.photos.saved} photo(s) to ${result.rootDir}. Open index.html to browse offline.`,
        );
      }
    },
    [showError, showSuccess, showToast],
  );

  const exportPhotosHandler = useCallback(
    async (photoIds: string[], title?: string) => {
      if (photoIds.length === 0 || exporting) return;
      if (typeof api.exportPhotos !== 'function') {
        showError('Export is unavailable. Restart the app to load the latest version.');
        return;
      }
      setExporting(true);
      showToast(`Exporting ${photoIds.length.toLocaleString()} photo(s)…`);
      try {
        const result = await api.exportPhotos(photoIds, undefined, title);
        reportExportResult(result);
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      } finally {
        setExporting(false);
      }
    },
    [exporting, reportExportResult, showError, showToast],
  );

  const exportQueryHandler = useCallback(
    async (query: PhotosQueryOptions, title?: string) => {
      if (exporting) return;
      if (typeof api.exportPhotosFromQuery !== 'function') {
        showError('Export is unavailable. Restart the app to load the latest version.');
        return;
      }
      setExporting(true);
      const resolvedTitle = title ?? describeExportTitle(query, people);
      showToast(`Exporting matching photos…`);
      try {
        const result = await api.exportPhotosFromQuery(query, undefined, resolvedTitle);
        reportExportResult(result);
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      } finally {
        setExporting(false);
      }
    },
    [exporting, people, reportExportResult, showError, showToast],
  );

  const embedSelectedMetadata = useCallback(
    async (photoIds: string[]) => {
      if (photoIds.length === 0 || !supportsMetadataEmbed()) return;
      try {
        const plan = await api.planEmbedMetadata({ photoIds });
        if (plan.embeddable.length === 0) {
          showToast('No selected photos can have metadata embedded.');
          return;
        }
        const skipped = plan.skipped.length;
        const message = [
          `Embed metadata into ${plan.embeddable.length} file${plan.embeddable.length === 1 ? '' : 's'}?`,
          'Image files may be re-encoded, which can slightly change file size or quality.',
          skipped > 0 ? `${skipped} item${skipped === 1 ? '' : 's'} will be skipped.` : '',
        ]
          .filter(Boolean)
          .join('\n\n');
        if (!(await confirmAsync({ message, destructive: true }))) return;
        startMetadataEmbed(
          { photoIds: plan.embeddable },
          `Embed metadata (${plan.embeddable.length})`,
          () => requestCatalogSync('metadata-embed-batch-complete', 'metadata-embed'),
        );
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
    },
    [showError, showToast, startMetadataEmbed, requestCatalogSync],
  );

  const exportAssistantResultsHandler = useCallback(
    async (response: Pick<AssistantChatResponse, 'suggestedFilters' | 'suggestedSimilar' | 'resultCount'>) => {
      if (response.suggestedSimilar) {
        const ids = [
          response.suggestedSimilar.anchorId,
          ...response.suggestedSimilar.matchIds.map((m) => m.id),
        ];
        await exportPhotosHandler(ids, `Similar to ${response.suggestedSimilar.anchorName}`);
        return;
      }
      if (response.suggestedFilters) {
        await exportQueryHandler(
          response.suggestedFilters,
          describeExportTitle(response.suggestedFilters, people),
        );
      }
    },
    [exportPhotosHandler, exportQueryHandler, people],
  );

  const handleFilterPerson = useCallback(
    (id: string | null, addToFilter = false) => {
      if (!id) {
        setPersonFilters([]);
        return;
      }
      if (addToFilter) addPersonFilter(id);
      else setPersonFilters([id]);
      goToLibrary(locationFilter);
    },
    [addPersonFilter, setPersonFilters, goToLibrary, locationFilter],
  );

  const exportToEditor = useCallback(
    (id: string) => {
      const p = resolvePhotoById(id);
      if (p) void openEditor(p);
    },
    [resolvePhotoById, openEditor],
  );

  const lightboxPhotoStableRef = useRef<{ id: string; photo: PhotoSummary } | undefined>(undefined);
  const resolveLightboxPhoto = useCallback(
    (id: string): PhotoSummary | undefined => {
      const resolved = resolvePhotoById(id);
      if (!resolved) return undefined;
      const cached = lightboxPhotoStableRef.current;
      if (
        cached?.id === id &&
        photoDisplayRevision(cached.photo) === photoDisplayRevision(resolved)
      ) {
        return cached.photo;
      }
      lightboxPhotoStableRef.current = { id, photo: resolved };
      return resolved;
    },
    [resolvePhotoById],
  );

  useEffect(() => {
    if (!lightboxPhotoId) lightboxPhotoStableRef.current = undefined;
  }, [lightboxPhotoId]);

  const handleLightboxNavigate = useCallback(
    (id: string) => {
      const viewId = primaryLivePhotoViewId(resolvePhotoById(id), resolvePhotoById) ?? id;
      setLightboxPhotoId(viewId);
      setPreviewPhotoId(viewId);
      const idx = browsePhotoIds.indexOf(viewId);
      if (!similarFilter && idx >= 0) {
        void libraryGrid.ensureLoadedIndex(idx);
        prefetchMediaRange(browsePhotoIds, idx, 3, resolvePhotoById);
      }
    },
    [browsePhotoIds, similarFilter, libraryGrid, resolvePhotoById],
  );

  const handleLightboxRequestPrefetch = useCallback(() => {
    if (!lightboxPhotoId || similarFilter) return;
    const idx = browsePhotoIds.indexOf(lightboxPhotoId);
    if (idx >= 0) {
      void libraryGrid.ensureLoadedIndex(idx);
      prefetchMediaRange(browsePhotoIds, idx, 3, resolvePhotoById);
    }
  }, [lightboxPhotoId, similarFilter, browsePhotoIds, libraryGrid, resolvePhotoById]);

  const lightboxHandlers = useMemo((): LightboxHandlers => {
    return {
      onNavigate: handleLightboxNavigate,
      onClose: closeLightbox,
      onEdit: openEditor,
      onShowSimilar: showSimilar,
      onFacesChanged: () => {},
      onViewInMessages: openMessageFromPhoto,
      onRescanLocation: (id) => void api.rescanLocation(id),
      onDownload: (ids) => void downloadBackupPhotos(ids),
      onAiAnalyze: (id) => analyzePhotos([id]),
      onSendToFolder: openSendToFolder,
      onDelete: deleteSelectedPhotos,
      onRepair: repairPhoto,
      onStraighten: (ids: string[]) => straightenPhotos(ids),
      onFilterPersonByName: filterByPersonName,
      onFilterSceneTag: filterBySceneTag,
      onExport: exportToEditor,
      onRequestPrefetch: similarFilter ? undefined : handleLightboxRequestPrefetch,
    };
  }, [
    handleLightboxNavigate,
    closeLightbox,
    openEditor,
    showSimilar,
    openMessageFromPhoto,
    downloadBackupPhotos,
    analyzePhotos,
    openSendToFolder,
    deleteSelectedPhotos,
    repairPhoto,
    straightenPhotos,
    filterByPersonName,
    filterBySceneTag,
    exportToEditor,
    similarFilter,
    handleLightboxRequestPrefetch,
  ]);

  const viewerOpenPhotoId =
    lightboxPhotoId ?? (previewPanelOpen && previewPhotoId ? previewPhotoId : null);

  const personPhotoPreviewHandlers = useMemo(
    () => ({
      onEdit: openEditor,
      onShowSimilar: showSimilar,
      onMetadataSaved: undefined,
      onFacesChanged: () => {},
      onViewInMessages: openMessageFromPhoto,
      onRescanLocation: (id: string) => void api.rescanLocation(id),
      onDownload: (ids: string[]) => void downloadBackupPhotos(ids),
      onAiAnalyze: (id: string) => analyzePhotos([id]),
      onSendToFolder: openSendToFolder,
      onDelete: deleteSelectedPhotos,
      onRepair: repairPhoto,
      onStraighten: (ids: string[]) => straightenPhotos(ids),
      onFilterPersonByName: filterByPersonName,
      onFilterSceneTag: filterBySceneTag,
      onExport: exportToEditor,
    }),
    [
      openEditor,
      showSimilar,
      openMessageFromPhoto,
      downloadBackupPhotos,
      analyzePhotos,
      openSendToFolder,
      deleteSelectedPhotos,
      repairPhoto,
      straightenPhotos,
      filterByPersonName,
      filterBySceneTag,
      exportToEditor,
    ],
  );

  const photoGridHostActions = useMemo(
    (): PhotoGridHostActions => ({
      onEdit: openEditor,
      onShowSimilar: showSimilar,
      onSendToFolder: openSendToFolder,
      onAiAnalyze: analyzePhotos,
      onRepair: repairPhoto,
      onStraighten: straightenPhotos,
      onRestoreStraighten: restoreStraightenPhoto,
      onDeleteSelected: deleteSelectedPhotos,
      onSlideshow: (scopeIds, startAtId) => startSlideshowFullscreen(startAtId, scopeIds),
      onViewInMessages: openMessageFromPhoto,
      onDownloadBackup: (ids) => void downloadBackupPhotos(ids),
      onExport: exportToEditor,
    }),
    [
      openEditor,
      showSimilar,
      openSendToFolder,
      analyzePhotos,
      repairPhoto,
      straightenPhotos,
      restoreStraightenPhoto,
      deleteSelectedPhotos,
      startSlideshowFullscreen,
      openMessageFromPhoto,
      downloadBackupPhotos,
      exportToEditor,
    ],
  );

  const handleAddLocation = useCallback(
    (path?: string) => {
      if (compactLayout && isBrowser() && !path) {
        locationMgmt.setAddLocationDialogOpen(true);
        return;
      }
      locationMgmt.addLocation(path);
    },
    [compactLayout, locationMgmt],
  );

  const handleLocationSelect = useCallback(
    (loc: import('../shared/types').ManagedLocation) => {
      if (isBackupLocation(loc) && loc.backupMeta?.locked) {
        locationMgmt.openUnlockDialog(loc);
        return;
      }
      setLocationFilter(loc.id);
      goToLibrary(loc.id, locationDisplayName(loc));
    },
    [setLocationFilter, goToLibrary, locationMgmt],
  );

  const handleSelectAllLocations = useCallback(() => {
    setLocationFilter('all');
    goToLibrary('all', 'All');
  }, [setLocationFilter, goToLibrary]);

  const openBackupMedia = useCallback(
    (loc: import('../shared/types').ManagedLocation) => {
      if (isBackupLocation(loc) && loc.backupMeta?.locked) {
        locationMgmt.openUnlockDialog(loc);
        return;
      }
      setLocationFilter(loc.id);
      setPhoneBrowser(null);
      goToLibrary(loc.id, locationDisplayName(loc));
    },
    [setLocationFilter, goToLibrary, locationMgmt.openUnlockDialog],
  );

  const openBackupPhoneData = useCallback(
    (loc: import('../shared/types').ManagedLocation) => {
      if (loc.backupMeta?.locked) {
        locationMgmt.openUnlockDialog(loc);
        return;
      }
      openPhoneBrowser(loc);
    },
    [openPhoneBrowser, locationMgmt.openUnlockDialog],
  );

  const navLeadingSlot = canGoBackNav ? (
    <NavBackButton onClick={onNavBackHandler} />
  ) : undefined;

  const libraryToolbarTitle = useMemo(() => {
    if (activeLocation) return locationDisplayName(activeLocation);
    return 'All';
  }, [activeLocation]);

  const openLibraryLightbox = useCallback(
    (id: string) => {
      const photo = resolvePhotoById(id);
      const viewId = primaryLivePhotoViewId(photo, resolvePhotoById) ?? id;
      setNavScopeIds(null);
      setStartSlideshow(false);
      setLightboxPhotoId(viewId);
      setPreviewPhotoId(viewId);
      if (!similarFilter) {
        const idx = librarySortedIds.indexOf(viewId);
        if (idx >= 0) {
          void libraryGrid.ensureLoadedIndex(idx);
          prefetchMediaRange(librarySortedIds, idx, 3, resolvePhotoById);
        }
      }
    },
    [resolvePhotoById, similarFilter, librarySortedIds, libraryGrid.ensureLoadedIndex],
  );

  const lightboxScopeLabel = useMemo(() => {
    if (locationFilter !== 'all') {
      const loc = locations.find((l) => l.id === locationFilter);
      if (loc) return locationDisplayName(loc);
    }
    return undefined;
  }, [locationFilter, locations]);

  const activeNavLeafId = useMemo(() => {
    if (contentNavLeafId) return contentNavLeafId;
    if (locationFilter === 'all') return 'all';
    if (locationFilter) return `loc:${locationFilter}`;
    return null;
  }, [contentNavLeafId, locationFilter]);

  const aiHubToolbarTitle = useMemo(() => {
    if (selectedPersonId) {
      const person = people.find((p) => p.id === selectedPersonId);
      if (person) return person.name;
    }
    return 'People';
  }, [selectedPersonId, people]);

  const setPeopleTab = useCallback(
    (tab: AiHubTab) => {
      setAiHubTab(tab);
      const params = { tab, personId: selectedPersonId };
      if (stackNavLayout && mobileNavigationRef.isReady()) {
        mobileNavigationRef.navigate('People', params);
      } else if (contentNavigationRef.isReady()) {
        contentNavigationRef.navigate('People', params);
      }
    },
    [stackNavLayout, selectedPersonId],
  );

  const selectPerson = useCallback(
    (personId: string | null) => {
      setSelectedPersonId(personId ?? undefined);
      if (stackNavLayout && mobileNavigationRef.isReady()) {
        mobileNavigationRef.navigate('People', {
          tab: 'people',
          personId: personId ?? undefined,
        });
      }
    },
    [stackNavLayout],
  );

  const locationPanelProps = {
    locationFilter,
    locationDropActive: locationMgmt.locationDropActive,
    locationDropError: locationMgmt.locationDropError,
    handleLocationDragEnter: locationMgmt.handleLocationDragEnter,
    handleLocationDragOver: locationMgmt.handleLocationDragOver,
    handleLocationDragLeave: locationMgmt.handleLocationDragLeave,
    handleLocationDrop: locationMgmt.handleLocationDrop,
    addLocation: handleAddLocation,
    renamingLocationId: locationMgmt.renamingLocationId,
    renameDraft: locationMgmt.renameDraft,
    setRenameDraft: locationMgmt.setRenameDraft,
    renameInputRef: locationMgmt.renameInputRef,
    locationClickTimerRef: locationMgmt.locationClickTimerRef,
    onLocationSelect: handleLocationSelect,
    onSelectAllLocations: handleSelectAllLocations,
    activeLeafId: activeNavLeafId,
    handleLocationContextMenu: locationMgmt.handleLocationContextMenu,
    handleLocationLongPress: locationMgmt.handleLocationLongPress,
    startLocationRename: locationMgmt.startLocationRename,
    commitLocationRename: locationMgmt.commitLocationRename,
    cancelLocationRename: locationMgmt.cancelLocationRename,
    isLocationActive: isLocationActive,
  };

  const phoneToolbarTitle = useMemo(() => {
    if (!phoneBrowser) return undefined;
    if (phoneBrowser.drillTitle) return phoneBrowser.drillTitle;
    return locationDisplayName(phoneBrowser.location);
  }, [phoneBrowser]);

  const librarySessionValue = useMemo((): LibrarySessionValue => {
    return {
      defaultToolbarTitle: libraryToolbarTitle,
      locations,
      leadingSlot: navLeadingSlot,
      onOpenPhoneBrowser:
        activeLocation && isBackupLocation(activeLocation) && !activeLocation.backupMeta?.locked
          ? () => openBackupPhoneData(activeLocation)
          : undefined,
      onUnlockBackup:
        activeLocation && isBackupLocation(activeLocation) && activeLocation.backupMeta?.locked
          ? () => locationMgmt.openUnlockDialog(activeLocation)
          : undefined,
      activeLocation,
      libraryViewMode,
      onLibraryViewModeChange: handleLibraryViewMode,
      kindFilter,
      onKindFilterChange: setKindFilter,
      groupBy,
      onGroupByChange: setGroupBy,
      sortMode,
      onSortModeChange: setSortMode,
      previewPanelOpen,
      onTogglePreviewPanel: handleTogglePreviewPanel,
      backupSourceFilter,
      onBackupSourceFilterChange: setBackupSourceFilter,
      showBackupSourceFilter,
      showMapView,
      onShowMapViewChange: setShowMapView,
      placeIds,
      onPlaceIdsChange: setPlaceIds,
      placeSearch,
      onPlaceSearchChange: setPlaceSearch,
      hasGeoFilter,
      onHasGeoFilterChange: setHasGeoFilter,
      libraryQueryOptions,
      geoBounds,
      onSetGeoBounds: setGeoBounds,
      onClearGeoBounds: () => setGeoBounds(undefined),
      personFilters,
      personFilterLabels,
      personMatch,
      onPersonMatchChange: setPersonMatch,
      onRemovePersonFilter: removePersonFilter,
      onClearPersonFilters: () => setPersonFilters([]),
      personFilter,
      onClearPersonFilter: () => setPersonFilter(null),
      tagFilters,
      onRemoveTagFilter: removeTagFilter,
      onClearTagFilters: () => setTagFilters([]),
      tagFilter,
      onClearTagFilter: () => setTagFilter(null),
      hasFacesFilter,
      onClearHasFacesFilter: () => setHasFacesFilter(false),
      nsfwOnlyFilter,
      onClearNsfwOnlyFilter: () => setNsfwOnlyFilter(false),
      dateFromMs,
      dateToMs,
      onClearDateFilter: () => {
        setDateFromMs(undefined);
        setDateToMs(undefined);
      },
      onExportAll:
        hasActiveLibraryFilters && visibleTotal > 0
          ? () => void exportQueryHandler(libraryQueryOptions)
          : undefined,
      searchQuery,
      onSearchQueryChange: setSearchQuery,
      onOpenSearchHub: () => searchHub.openSearchHub(librarySearchState),
      librarySearchState,
      onClearAllFilters: clearAllLibraryFilters,
      onClearResultLimit: () => {
        setResultLimit(undefined);
        setRecencyIntent(false);
      },
      catalogHasContent,
      catalogPending,
      similarFilter,
      onClearSimilarFilter: clearSimilarFilter,
      selectedIds,
      selectedAllBackup,
      selectedReadOnly,
      selectedHasDeletable,
      onSendToFolder: openSendToFolder,
      onDownloadBackup: (ids) => void downloadBackupPhotos(ids),
      onExportSelected:
        selectedIds.size > 0 ? () => void exportPhotosHandler([...selectedIds]) : undefined,
      onEmbedMetadata:
        selectedIds.size > 0 && supportsMetadataEmbed() && !selectedAllBackup
          ? () => void embedSelectedMetadata([...selectedIds])
          : undefined,
      embedMetadataOnSave: settings?.embedMetadataOnSave,
      onDeleteSelected: deleteSelectedPhotos,
      onClearSelection: clearSelection,
      visibleTotal,
      searchResultCount: hasActiveLibraryFilters ? visibleTotal : undefined,
      libraryGrid,
      libraryQueryEnabled,
      sections,
      selectionAnchorId,
      similarDistances,
      similarLoading,
      previewResize,
      previewPhoto,
      previewNavIndex,
      previewNavIds,
      previewNavTotal,
      lightboxHighlightFaceIds,
      onPreviewNavigate: handlePreviewNavigate,
      onOpenFullscreen: openFullscreenFromPreview,
      onClosePreview: closePreview,
      onOpenEditor: openEditor,
      onShowSimilar: showSimilar,
      onOpenMessageFromPhoto: openMessageFromPhoto,
      onAnalyzePhotos: analyzePhotos,
      onSendToFolderSingle: openSendToFolder,
      onRepairPhoto: repairPhoto,
      onStraightenPhotos: straightenPhotos,
      onRestoreStraightenPhoto: restoreStraightenPhoto,
      onFilterByPersonName: filterByPersonName,
      onFilterSceneTag: filterBySceneTag,
      onPhotoSelect: handlePhotoSelect,
      resolveSelectionId,
      onOpenLightbox: openLibraryLightbox,
      onPreview: handleOpenPreview,
      onPreviewMetadata: handleOpenPreviewMetadata,
      onStartSlideshowFromContext:
        visibleTotal > 1 || selectedIds.size > 1 ? startSlideshowFromContext : undefined,
      addLocation: handleAddLocation,
      onExportToEditor: exportToEditor,
      compactLayout,
      showResizeHandles,
      pendingGridRefresh: pendingLibraryGridRefresh,
      onApplyPendingGridRefresh: () => void applyPendingLibraryGridRefresh(),
      onDismissPendingGridRefresh: dismissPendingLibraryGridRefresh,
    };
  }, [
    libraryToolbarTitle,
    locations,
    navLeadingSlot,
    activeLocation,
    openBackupPhoneData,
    libraryViewMode,
    handleLibraryViewMode,
    kindFilter,
    groupBy,
    sortMode,
    previewPanelOpen,
    handleTogglePreviewPanel,
    backupSourceFilter,
    showBackupSourceFilter,
    showMapView,
    placeIds,
    placeSearch,
    hasGeoFilter,
    geoBounds,
    personFilters,
    personFilterLabels,
    personMatch,
    tagFilters,
    hasFacesFilter,
    searchQuery,
    nsfwOnlyFilter,
    mergeLibrarySearchPatch,
    searchHub,
    librarySearchState,
    clearAllLibraryFilters,
    hasActiveLibraryFilters,
    dateFromMs,
    dateToMs,
    exportQueryHandler,
    libraryQueryOptions,
    clearSimilarFilter,
    similarFilter,
    selectedIds,
    selectedAllBackup,
    selectedReadOnly,
    selectedHasDeletable,
    openSendToFolder,
    downloadBackupPhotos,
    deleteSelectedPhotos,
    clearSelection,
    visibleTotal,
    catalogHasContent,
    catalogPending,
    sections,
    libraryGrid,
    libraryQueryEnabled,
    pendingLibraryGridRefresh,
    applyPendingLibraryGridRefresh,
    dismissPendingLibraryGridRefresh,
    selectionAnchorId,
    similarDistances,
    similarLoading,
    previewResize,
    previewPhoto,
    previewNavIndex,
    previewNavIds,
    previewNavTotal,
    lightboxHighlightFaceIds,
    openFullscreenFromPreview,
    closePreview,
    openEditor,
    showSimilar,
    handlePreviewNavigate,
    openMessageFromPhoto,
    analyzePhotos,
    repairPhoto,
    straightenPhotos,
    filterByPersonName,
    filterBySceneTag,
    handlePhotoSelect,
    resolveSelectionId,
    openLibraryLightbox,
    handleOpenPreview,
    handleOpenPreviewMetadata,
    startSlideshowFromContext,
    handleAddLocation,
    exportToEditor,
    compactLayout,
    showResizeHandles,
    settings?.embedMetadataOnSave,
    embedSelectedMetadata,
    exportPhotosHandler,
    locationMgmt.openUnlockDialog,
    removePersonFilter,
    personFilter,
    tagFilter,
  ]);

  const sessionActions = useMemo(
    () => ({
      setContentNavLeafId,
      setLocationFilter,
      clearResumeTask,
      handleViewTask,
      onNavBack: onNavBackHandler,
    }),
    [setContentNavLeafId, setLocationFilter, clearResumeTask, handleViewTask, onNavBackHandler],
  );

  const sessionState = useMemo(
    () => ({
      locations,
      reviewBadgeCount,
      activeNavLeafId,
      locationPanelProps: { ...locationPanelProps, locations },
      resumeTaskId,
      renderPeople: (params: { tab?: string; personId?: string }) => (
        <AppErrorBoundary label="People">
          <Suspense fallback={<ViewLoading />}>
            <AiHubPanel
              locations={locations}
              selectedPhotoIds={
                effectiveSelectedPhotoIds.length > 0 ? effectiveSelectedPhotoIds : undefined
              }
              settings={aiSettings}
              activeTab={(params.tab as AiHubTab) ?? aiHubTab}
              onTabChange={setPeopleTab}
              toolbarTitle={aiHubToolbarTitle}
              leadingSlot={navLeadingSlot}
              forceReanalyze={aiForceReanalyze}
              onForceReanalyzeChange={setAiForceReanalyze}
              reviewBadgeCount={reviewBadgeCount}
              reviewStats={reviewStats}
              onReviewBadgeChange={handleReviewBadgeChange}
              onSettingsUpdated={(ai) => updateSettings((s) => (s ? { ...s, ai } : s))}
              onOpenPhoto={openContextPhoto}
              photoPreviewHandlers={personPhotoPreviewHandlers}
              photoGridHostActions={photoGridHostActions}
              onEmbedPersonPhotos={
                supportsMetadataEmbed()
                  ? (ids) => void embedSelectedMetadata(ids)
                  : undefined
              }
              onExportPersonPhotos={(ids) => void exportPhotosHandler(ids)}
              personFilter={personFilter}
              onFilterPerson={handleFilterPerson}
              selectedPersonId={params.personId ?? selectedPersonId}
              onSelectPerson={selectPerson}
              drillIn={stackNavLayout}
              onPersonDeleted={onNavBackHandler}
              resumeTaskId={resumeTaskId}
              onResumeConsumed={clearResumeTask}
            />
          </Suspense>
        </AppErrorBoundary>
      ),
      renderTool: (tool: string) => {
        if (tool === 'edit') {
          return (
            <EditedPhotosPicker locations={locations} onEdit={openEditor} leadingSlot={navLeadingSlot} />
          );
        }
        const toolId = tool as import('@shell/nav/descriptions').ToolId;
        return (
          <ToolShell title={toolTitle(toolId)} leadingSlot={navLeadingSlot}>
            <AppErrorBoundary label={tool}>
              <Suspense fallback={<ViewLoading />}>
                {tool === 'organize' && (
                  <OrganizeWizard
                    locations={locations}
                    resumeTaskId={resumeTaskId}
                    onResumeConsumed={clearResumeTask}
                  />
                )}
                {tool === 'repair' && (
                  <ImageRepairWizard
                    locations={locations}
                    resumeTaskId={resumeTaskId}
                    onResumeConsumed={clearResumeTask}
                  />
                )}
                {tool === 'straighten' && (
                  <StraightenWizard
                    locations={locations}
                    resumeTaskId={resumeTaskId}
                    onResumeConsumed={clearResumeTask}
                  />
                )}
                {tool === 'duplicates' && (
                  <DuplicateWizard
                    locations={locations}
                    resumeTaskId={resumeTaskId}
                    onResumeConsumed={clearResumeTask}
                    onEdit={openEditor}
                    onShowSimilar={showSimilar}
                    similarLoading={similarLoading}
                    onAiAnalyze={analyzePhotos}
                    onDownload={(ids) => void downloadBackupPhotos(ids)}
                    onViewInMessages={openMessageFromPhoto}
                    onOpenLightbox={setLightboxPhotoId}
                  />
                )}
                {tool === 'analyze' && (
                  <AnalyzeWizard
                    locations={locations}
                    selectedPhotoIds={selectedIds.size > 0 ? [...selectedIds] : undefined}
                    forceReanalyze={aiForceReanalyze}
                    onForceReanalyzeChange={setAiForceReanalyze}
                    onReviewFaces={() => setPeopleTab('review')}
                    resumeTaskId={resumeTaskId}
                    onResumeConsumed={clearResumeTask}
                  />
                )}
                {tool === 'embed-metadata' && (
                  <EmbedMetadataWizard
                    locations={locations}
                    selectedPhotoIds={selectedIds.size > 0 ? [...selectedIds] : undefined}
                    libraryQuery={libraryQueryOptions}
                    hasActiveLibraryFilters={hasActiveLibraryFilters}
                    libraryMatchCount={visibleTotal}
                    resumeTaskId={resumeTaskId}
                    onResumeConsumed={clearResumeTask}
                  />
                )}
                {tool === 'phone-backup-export' && (
                  <PhoneBackupExportWizard
                    locations={locations}
                    onOpenLocation={(locationId) => {
                      const loc = locations.find((l) => l.id === locationId);
                      if (loc) {
                        setLocationFilter(loc.id);
                        goToLibrary(loc.id, locationDisplayName(loc));
                      }
                    }}
                    initialScopeIds={phoneBackupExportInitialScope}
                    resumeTaskId={resumeTaskId}
                    onResumeConsumed={clearResumeTask}
                  />
                )}
              </Suspense>
            </AppErrorBoundary>
          </ToolShell>
        );
      },
      renderTasks: () => <BackgroundTasksPanel onViewTask={handleViewTask} />,
      renderPhoneBrowser: (params: Record<string, unknown>) => {
        const loc = locations.find((l) => l.id === params.locationId);
        if (!loc) return null;
        return (
          <PhoneBrowserRouteView
            params={params}
            locations={locations}
            phoneBrowser={phoneBrowser}
            setPhoneBrowser={setPhoneBrowser}
            onExportBackup={openPhoneBackupExportWizard}
            leadingSlot={navLeadingSlot}
            toolbarTitle={phoneToolbarTitle}
            shellDrillIn={stackNavLayout}
            onPhoneDrillIn={(patch) =>
              patchPhoneBrowser({
                category: patch.category,
                chatId: patch.chatId,
                itemId: patch.itemId,
                drillTitle: patch.title,
              })
            }
            onPhoneCategoryChange={(category) =>
              patchPhoneBrowser({
                category,
                chatId: undefined,
                itemId: undefined,
                highlightMessageId: undefined,
                drillTitle: undefined,
              })
            }
            onBrowseMedia={() => openBackupMedia(loc)}
            onUnlock={() => locationMgmt.openUnlockDialog(loc)}
            onOpenPhoto={(id) => {
              const viewId =
                primaryLivePhotoViewId(resolvePhotoById(id), resolvePhotoById) ?? id;
              setNavScopeIds(null);
              setLightboxPhotoId(viewId);
            }}
            cameraRollActions={{
              locations,
              onOpenLightbox: (id, scopeIds) => {
                const viewId =
                  primaryLivePhotoViewId(resolvePhotoById(id), resolvePhotoById) ?? id;
                setNavScopeIds(filterViewerPhotoIds(scopeIds));
                setLightboxPhotoId(viewId);
              },
              onStartSlideshow: startSlideshowFullscreen,
              onEdit: openEditor,
              onShowSimilar: showSimilar,
              similarLoading,
              onSendToFolder: openSendToFolder,
              onAiAnalyze: analyzePhotos,
              onDownloadBackup: (ids) => void downloadBackupPhotos(ids),
              onViewInMessages: openMessageFromPhoto,
              onFacesChanged: () => {},
            }}
          />
        );
      },
      canGoBack: canGoBackNav,
    }),
    [
      locations,
      reviewBadgeCount,
      activeNavLeafId,
      locationPanelProps,
      resumeTaskId,
      settings,
      selectedIds,
      effectiveSelectedPhotoIds,
      aiHubTab,
      setPeopleTab,
      aiForceReanalyze,
      handleReviewBadgeChange,
      updateSettings,
      openContextPhoto,
      personPhotoPreviewHandlers,
      photoGridHostActions,
      embedSelectedMetadata,
      exportPhotosHandler,
      personFilter,
      handleFilterPerson,
      selectedPersonId,
      aiHubToolbarTitle,
      stackNavLayout,
      selectPerson,
      navLeadingSlot,
      openEditor,
      syncPhotos,
      showSimilar,
      similarLoading,
      analyzePhotos,
      downloadBackupPhotos,
      openMessageFromPhoto,
      applyAssistantFilters,
      phoneBrowser,
      openPhoneBackupExportWizard,
      patchPhoneBrowser,
      phoneToolbarTitle,
      openBackupMedia,
      startSlideshowFullscreen,
      openSendToFolder,
    ],
  );

  return (
    <LibrarySessionProvider value={librarySessionValue}>
    <AppShell
      sessionActions={sessionActions}
      sessionState={sessionState}
      viewportLayout={viewportLayout}
      touchPrimary={touchPrimary}
      apiConnected={apiConnected}
      apiBannerDismissed={apiBannerDismissed}
      onDismissApiBanner={() => setApiBannerDismissed(true)}
    >
      {viewerOpenPhotoId ? <ViewerOrchestrationBridge openPhotoId={viewerOpenPhotoId} /> : null}
      {lightboxPhotoId && !editorPhoto && (
        <Suspense fallback={null}>
          <Lightbox
            photoIds={browsePhotoIds}
            photoId={lightboxPhotoId}
            photosById={lookupPhotosById}
            getPhoto={resolveLightboxPhoto}
            scopeLabel={lightboxScopeLabel}
            similarLoading={similarLoading}
            similarDistance={similarDistances?.get(lightboxPhotoId)}
            highlightFaceIds={lightboxHighlightFaceIds}
            autoStartSlideshow={startSlideshow}
            onSlideshowStarted={() => setStartSlideshow(false)}
            initialSlideshowSeconds={lightboxSlideshowSeconds}
            handlers={lightboxHandlers}
          />
        </Suspense>
      )}

        {editorPhoto && (
          <AppErrorBoundary label="Editor">
            <Suspense fallback={<ViewLoading />}>
              <EditorShell
                photo={editorPhoto}
                layout={viewportLayout}
                touchPrimary={touchPrimary}
                onClose={() => {
                  setEditorPhoto(null);
                }}
                onSaved={() => {
                  publish('ui.editorSaved', { photoId: editorPhoto.id }, 'client.editorSaved');
                }}
              />
            </Suspense>
          </AppErrorBoundary>
        )}

        {sendToFolderPhotos.length > 0 && (
          <Suspense fallback={null}>
            <SendToFolderDialog
              photos={sendToFolderPhotos}
              locations={locations}
              onClose={() => setSendToFolderIds(null)}
              onMoved={clearSelection}
            />
          </Suspense>
        )}

        {locationMgmt.unlockTarget && (
          <Suspense fallback={null}>
            <BackupUnlockDialog
              label={locationDisplayName(locationMgmt.unlockTarget)}
              onUnlock={locationMgmt.handleUnlockBackup}
              onClose={locationMgmt.advanceUnlockQueue}
            />
          </Suspense>
        )}

        {locationMgmt.removeLocationTarget && (
          <Suspense fallback={null}>
            <RemoveLocationDialog
              location={locationMgmt.removeLocationTarget}
              nestedBackups={locations.filter((l) => l.parentId === locationMgmt.removeLocationTarget!.id)}
              onConfirm={locationMgmt.confirmRemoveLocation}
              onClose={() => locationMgmt.setRemoveLocationTarget(null)}
            />
          </Suspense>
        )}

        {locationMgmt.locationContextMenu && (
          <Suspense fallback={null}>
            <LocationContextMenu
              state={locationMgmt.locationContextMenu}
              onClose={() => locationMgmt.setLocationContextMenu(null)}
              onBrowseMedia={(loc) => openBackupMedia(loc)}
              onOpenPhoneBrowser={(loc) => openBackupPhoneData(loc)}
              onExportBackup={(loc) => openPhoneBackupExportWizard(loc)}
              onMergeBackups={(loc) => openPhoneBackupExportWizard(loc)}
              canMergeBackups={unlockedBackupCount >= 2}
              onRename={(loc) => locationMgmt.startLocationRename(loc)}
              onRescan={(loc) => {
                void api.rescanLocation(loc.id);
              }}
              onUnlock={(loc) => locationMgmt.openUnlockDialog(loc)}
              onRemove={(loc) => {
                locationMgmt.setLocationContextMenu(null);
                locationMgmt.setRemoveLocationTarget(loc);
              }}
            />
          </Suspense>
        )}

        <Suspense fallback={null}>
          <AddLocationDialog
            open={locationMgmt.addLocationDialogOpen}
            onClose={() => locationMgmt.setAddLocationDialogOpen(false)}
            onAdd={(path) => handleAddLocation(path)}
          />
        </Suspense>

      {libraryAssistantAccessible && (
        <Suspense fallback={null}>
          <LibraryAssistantDrawer
            open={assistantOpen}
            onClose={closeAssistant}
            onApplyFilters={applyAssistantFilters}
            onExportResults={(response) => void exportAssistantResultsHandler(response)}
            getAssistantContext={getAssistantContext}
          />
          <AssistantFab
            hidden={assistantOpen || !!lightboxPhotoId || !!editorPhoto}
          />
        </Suspense>
      )}

      <SearchHub
        open={searchHub.open}
        draft={searchHub.draft}
        people={people}
        locations={locations}
        onDraftChange={searchHub.setDraft}
        onApply={applySearchHubState}
        onClose={searchHub.closeSearchHub}
      />

    </AppShell>
    </LibrarySessionProvider>
  );
}
