import { lazy, Suspense, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { isBrowser, isCompactLayout, supportsAiAnalysis, supportsLibraryAssistant, supportsMetadataEmbed, usesStackNavigation } from '../platform';
import type { PhoneBrowserState } from '../components/phone/PhoneBrowserView';
import ViewLoading from '../components/ViewLoading';
import ToolShell from '../components/ToolShell';
import BackgroundTasksPanel from '../components/BackgroundTasksPanel';
import AppErrorBoundary from '../components/AppErrorBoundary';
import { useBackgroundTaskActions } from '../context/BackgroundTasks';
import { useOrchestrationPublish } from '../orchestration/OrchestrationProvider';
import { useCatalogRequestSync } from '../orchestration/useCatalogRequestSync';
import { LIBRARY_SESSION_KEY } from '../orchestration/sessionKeys';
import { isSubscriberSkipped } from '../orchestration/bypass';
import { useToast } from '../context/Toast';
import { useDeletePhotos } from '../hooks/useDeletePhotos';
import { useLibraryGrid, libraryGridLoadedScopeIds, libraryGridPhotoIdsInFlatRange } from '../libraryGrid/useLibraryGrid';
import { useLibraryRefreshPolicy } from '../hooks/useLibraryRefreshPolicy';
import { useLibraryGridRefreshGate } from '../hooks/useLibraryGridRefreshGate';
import { prefetchMediaRange } from '../media/MediaPrefetch';
import { usePhotoLookup } from '../hooks/usePhotoLookup';
import { getPhotoFromCache } from '../hooks/photoCache';
import { usePhotoCacheSync } from '../hooks/usePhotoCacheSync';
import { SearchHub } from '../components/search/SearchHub';
import { useSearchHub } from '../components/search/useSearchHub';
import {
  fromPhotosQueryOptions,
  hasActiveLibraryFilters as isLibrarySearchActive,
  toPhotosQueryOptions,
  type LibrarySearchState,
} from '../shared/librarySearch';
import { useResize } from '../hooks/useResize';
import { useReviewStatsQuery, useInvalidateReviewStatsQuery, usePeopleQuery } from '../hooks/useDataQueries';
import { useRouteFocused } from '../hooks/useRouteFocused';
import AppBootstrap from './AppBootstrap';
import AppShell from './AppShell';
import { useAppBootstrap } from './AppBootstrapContext';
import { DEFAULT_SHELL_SETTINGS } from './shellSettings';
import { markLibraryDataReady } from './bootMetrics';
import { bootMark, bootMarkOnce } from '../shared/bootLog';
import { noteAppLoadBypassed, noteAppLoadMilestone, noteAppLoadSecondary } from './appLoadLog';
import { useStartupBypassEnabled } from '../hooks/useBypassToggles';
import { loadEditorFeatureStyles } from '../styles/loadStyles';
import { isBackupLocation, isBackupPhoto } from '../backupPhotos';
import { locationDisplayName } from '../format';
import { createBlankEditorPhoto } from '../editor/blankDocument';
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
import { buildAssistantScreenContext } from '../shared/assistantContext';
import { describeExportTitle } from '../shared/describeExportTitle';
import { effectiveMediaKind } from '../shared/mediaKind';
import { loadLayoutPrefs, PREVIEW_PANEL_MAX_WIDTH, PREVIEW_PANEL_MIN_WIDTH, requestPreviewDetails, updateLayoutPrefs } from '../shared/layoutPrefs';
import { filterHiddenLivePhotoCompanionIds, primaryLivePhotoViewId } from '../shared/livePhotoView';
import { photoDisplayRevision } from '../shared/photoDisplayRevision';
import { resolveSlideshowScope } from '../shared/slideshow';
import type { PhotoGridHostActions } from '../shared/photoGridActions';
import { useGlobalFeedbackBridge } from '../hooks/useGlobalFeedbackBridge';
import { confirmAsync } from '../lib/globalFeedback';
import { useViewport } from '../hooks/useViewport';
import {
  navigateFromAction,
  navigateLibrary,
  navigateToPhoneBrowser,
} from '../navigation/navigateFromAction';
import { contentNavigationRef, mobileNavigationRef } from '../navigation/navigationRef';
import {
  closeAssistantOverlay,
  registerAssistantOverlay,
  toggleAssistantOverlay,
  unregisterAssistantOverlay,
} from '../navigation/assistantOverlayRef';
import { shouldIgnoreAppShortcuts } from '../keyboard';
import { isMobileFirstLevelNavigation } from '../navigation/isMobileFirstLevelNavigation';
import { toolTitle } from '../app/nav/descriptions';
import type { AiHubTab } from '../components/AiHubPanel';
import NavBackButton from '../components/ui/NavBackButton';
import { useLibraryFilters } from './useLibraryFilters';
import { useLocationManagement } from './useLocationManagement';
import { useAppOverlays } from './useAppOverlays';
import { usePhoneBrowserNavigation } from './usePhoneBrowserNavigation';
import PhoneBrowserRouteView from './PhoneBrowserRouteView';
import { LibrarySessionProvider, type LibrarySessionValue } from '../context/LibrarySessionContext';
import { ViewerOrchestrationBridge } from '../orchestration/ViewerOrchestrationBridge';
import type { LightboxHandlers } from '../components/Lightbox';

const EditorShell = lazy(() => import('../components/editor/EditorShell'));
const DuplicateWizard = lazy(() => import('../components/DuplicateWizard'));
const OrganizeWizard = lazy(() => import('../components/OrganizeWizard'));
const AiHubPanel = lazy(() => import('../components/AiHubPanel'));
const LibraryAssistantDrawer = lazy(() => import('../components/LibraryAssistantDrawer'));
const AssistantFab = lazy(() => import('../components/AssistantFab'));
const ImageRepairWizard = lazy(() => import('../components/ImageRepairWizard'));
const StraightenWizard = lazy(() => import('../components/StraightenWizard'));
const AnalyzeWizard = lazy(() => import('../components/AnalyzeWizard'));
const EmbedMetadataWizard = lazy(() => import('../components/EmbedMetadataWizard'));
const PhoneBackupExportWizard = lazy(() => import('../components/PhoneBackupExportWizard'));
const Lightbox = lazy(() => import('../components/Lightbox'));
const SendToFolderDialog = lazy(() => import('../components/SendToFolderDialog'));
const BackupUnlockDialog = lazy(() => import('../components/BackupUnlockDialog'));
const AddLocationDialog = lazy(() => import('../components/AddLocationDialog'));
const RemoveLocationDialog = lazy(() => import('../components/RemoveLocationDialog'));
const LocationContextMenu = lazy(() => import('../components/LocationContextMenu'));
const EditedPhotosPicker = lazy(() => import('../components/EditedPhotosPicker'));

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

  const { data: reviewStats, isSuccess: reviewStatsSuccess } = useReviewStatsQuery(
    supportsAiAnalysis() && settingsEnabled && peopleLoadEnabled,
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
    hideNsfwFilter,
    setHideNsfwFilter,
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
    clearAllLibraryFilters,
  } = useLibraryFilters();

  const searchHub = useSearchHub();
  const [catalogTotal, setCatalogTotal] = useState(0);

  const removedFromLibraryRef = useRef<Set<string>>(new Set());
  const libraryDeltaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reviewStatsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingLibraryDeltaRef = useRef<import('../shared/types').PhotosSyncResult | null>(null);
  const applyLibrarySyncDeltaRef = useRef<(delta: import('../shared/types').PhotosSyncResult) => void>(
    () => {},
  );

  const librarySyncDebounceMs = useCallback((delta: import('../shared/types').PhotosSyncResult) => {
    if (delta.removed.length > 0) return 0;
    if (delta.added.length > 0) return 1500;
    const hints = delta.changeHints ? Object.values(delta.changeHints).flat() : [];
    if (
      hints.length > 0 &&
      hints.every((scope) => scope === 'metadata' || scope === 'edit-overlay')
    ) {
      return 400;
    }
    return 1500;
  }, []);

  const queueLibrarySyncDelta = useCallback((delta: import('../shared/types').PhotosSyncResult) => {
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
  }, [librarySyncDebounceMs]);

  const { syncPhotos } = usePhotoCacheSync(queueLibrarySyncDelta);

  const [phoneBrowser, setPhoneBrowser] = useState<PhoneBrowserState | null>(null);
  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null);
  const [previewFlatIndex, setPreviewFlatIndex] = useState<number | null>(null);
  const [previewPanelOpen, setPreviewPanelOpen] = useState(() => loadLayoutPrefs().previewPanelOpen);
  const [navScopeIds, setNavScopeIds] = useState<string[] | null>(null);
  const [startSlideshow, setStartSlideshow] = useState(false);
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const [similarFilter, setSimilarFilter] = useState<{
    anchorId: string;
    anchorName: string;
    matchIds: { id: string; distance: number }[];
  } | null>(null);
  const [similarLoading, setSimilarLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const { layout: viewportLayout, touchPrimary } = useViewport();
  const stackNavLayout = usesStackNavigation(viewportLayout);
  const compactLayout = isCompactLayout(viewportLayout);
  const showResizeHandles = viewportLayout === 'desktop';

  const [aiHubTab, setAiHubTab] = useState<AiHubTab>('people');
  const [selectedPersonId, setSelectedPersonId] = useState<string | undefined>();
  const [contentNavLeafId, setContentNavLeafId] = useState<string | null>(null);
  const closeAssistant = useCallback(() => setAssistantOpen(false), [setAssistantOpen]);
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
      setResumeTaskId(task.id);
      let action: import('../app/nav/types').NavAction | null = null;
      if (task.kind === 'dupe-scan') {
        action = { type: 'tool', tool: 'duplicates' };
      } else if (task.kind === 'organize-apply') {
        action = { type: 'tool', tool: 'organize' };
      } else if (task.kind === 'ai-analysis') {
        action = { type: 'tool', tool: 'analyze' };
      } else if (task.kind === 'image-repair') {
        action = { type: 'tool', tool: 'repair' };
      } else if (task.kind === 'image-straighten') {
        action = { type: 'tool', tool: 'straighten' };
      } else if (task.kind === 'metadata-embed') {
        action = { type: 'tool', tool: 'embed-metadata' };
      } else if (task.kind === 'phone-backup-export') {
        action = { type: 'tool', tool: 'phone-backup-export' };
      }
      if (!action) return;
      if (stackNavLayout && mobileNavigationRef.isReady()) {
        navigateFromAction(mobileNavigationRef as never, action);
      } else if (contentNavigationRef.isReady()) {
        navigateFromAction(contentNavigationRef as never, action, { desktop: true });
      }
    },
    [stackNavLayout],
  );

  const [layoutPrefs] = useState(() => loadLayoutPrefs());
  const previewResize = useResize({
    initial: layoutPrefs.previewWidth,
    min: PREVIEW_PANEL_MIN_WIDTH,
    max: PREVIEW_PANEL_MAX_WIDTH,
    axis: 'horizontal',
    invert: true,
    onCommit: (previewWidth) => updateLayoutPrefs({ previewWidth }),
  });

  const locations = settings?.locations ?? [];
  const unlockedBackupCount = useMemo(
    () => locations.filter((loc) => isBackupLocation(loc) && !loc.backupMeta?.locked).length,
    [locations],
  );

  const { data: people = [], isSuccess: peopleSuccess } = usePeopleQuery({
    enabled:
      peopleLoadEnabled &&
      (peopleRouteFocused || personFilters.length > 0 || searchHub.open),
  });

  const locationMgmt = useLocationManagement({
    locations,
    locationFilter,
    setLocationFilter,
    onNavigateLibrary: () => goToLibrary('all', 'All'),
    requestCatalogSync,
    setSettings,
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

  const libraryQueryOptions = useMemo(() => {
    const locs = settings?.locations ?? [];
    const locationIds = locationFilter === 'all' ? undefined : [locationFilter];
    const activeLoc = locs.find((l) => l.id === locationFilter);
    const locationBackupSource =
      activeLoc && isBackupLocation(activeLoc) && backupSourceFilter !== 'all'
        ? backupSourceFilter
        : undefined;

    const options = toPhotosQueryOptions(librarySearchState, locationIds);

    if (similarFilter) {
      return {
        ...options,
        photoIds: [similarFilter.anchorId, ...similarFilter.matchIds.map((m) => m.id)],
        groupBy: 'none' as const,
        backupSource: options.backupSource ?? locationBackupSource,
      };
    }

    return {
      ...options,
      backupSource: options.backupSource ?? locationBackupSource,
    };
  }, [settings?.locations, locationFilter, librarySearchState, similarFilter, backupSourceFilter]);

  const libraryQueryEnabled =
    libraryPhotosLoadEnabled &&
    settingsEnabled &&
    (libraryRouteFocused || similarFilter != null);
  const libraryGrid = useLibraryGrid(libraryQueryOptions, libraryQueryEnabled);

  const {
    pendingRefresh: pendingLibraryGridRefresh,
    confirmBeforeFullRefresh,
    applyPendingRefresh: applyPendingLibraryGridRefresh,
    dismissPendingRefresh: dismissPendingLibraryGridRefresh,
    onFullRefreshDeferred: onLibraryGridFullRefreshDeferred,
  } = useLibraryGridRefreshGate(libraryGrid);

  const libraryPhotosBypassLoggedRef = useRef(false);
  useEffect(() => {
    if (libraryPhotosLoadEnabled || libraryPhotosBypassLoggedRef.current) return;
    libraryPhotosBypassLoggedRef.current = true;
    bootMark('renderer:library-photos-ready', { bypassed: true });
    noteAppLoadBypassed('libraryPhotos');
  }, [libraryPhotosLoadEnabled]);

  useEffect(() => {
    if (!libraryQueryEnabled) return;
    const locs = settings?.locations ?? [];
    const locationIds = locationFilter === 'all' ? undefined : [locationFilter];
    void api
      .queryPhotosSnapshot({ locationIds, kind: 'all' })
      .then((snapshot) => setCatalogTotal(snapshot.total))
      .catch(() => setCatalogTotal(libraryGrid.total));
  }, [libraryQueryEnabled, settings?.locations, locationFilter, libraryGrid.total]);

  const catalogHasContent = catalogTotal > 0;

  const applyLibrarySyncDelta = useLibraryRefreshPolicy(libraryGrid, {
    tagFilters,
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
    return libraryGridLoadedScopeIds(libraryGrid.getPhotoAt, libraryGrid.total);
  }, [similarFilter, sections, libraryGrid.getPhotoAt, libraryGrid.total, libraryGrid.loadedCount]);

  const librarySortedIdsRef = useRef(librarySortedIds);
  librarySortedIdsRef.current = librarySortedIds;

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
      const idx = librarySortedIds.indexOf(id);
      if (idx >= 0) return libraryGrid.getPhotoAt(idx);
      for (let i = 0; i < libraryGrid.total; i++) {
        const photo = libraryGrid.getPhotoAt(i);
        if (photo?.id === id) return photo;
      }
      return undefined;
    },
    [lookupPhotosById, librarySortedIds, libraryGrid.getPhotoAt, libraryGrid.total],
  );

  const hideLivePhotoCompanions = settings.hideLivePhotoCompanions !== false;

  const filterViewerPhotoIds = useCallback(
    (ids: string[]) =>
      filterHiddenLivePhotoCompanionIds(ids, resolvePhotoById, hideLivePhotoCompanions),
    [resolvePhotoById, hideLivePhotoCompanions],
  );

  const visibleTotal = similarFilter ? sections.reduce((n, s) => n + s.photos.length, 0) : libraryGrid.total;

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
  }, [
    libraryPhotosLoadEnabled,
    libraryQueryEnabled,
    libraryGrid.loading,
    libraryGrid.total,
  ]);

  const libraryReadyLoggedRef = useRef(false);
  useEffect(() => {
    if (!libraryGrid.loading && libraryRouteFocused && !libraryReadyLoggedRef.current) {
      libraryReadyLoggedRef.current = true;
      markLibraryDataReady({ total: libraryGrid.total });
    }
  }, [libraryGrid.loading, libraryRouteFocused, libraryGrid.total]);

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

  const visiblePhotoIds = useMemo(
    () => filterViewerPhotoIds(librarySortedIds),
    [librarySortedIds, filterViewerPhotoIds],
  );

  const browsePhotoIds = useMemo(
    () =>
      filterViewerPhotoIds(
        navScopeIds && navScopeIds.length > 0 ? navScopeIds : librarySortedIds,
      ),
    [navScopeIds, librarySortedIds, filterViewerPhotoIds],
  );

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
    [resolvePhotoById, hideLivePhotoCompanions],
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
  }, [lightboxPhotoId]);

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
    [
      previewPhotoId,
      previewFlatIndex,
      similarFilter,
      sections,
      libraryGrid.getPhotoAt,
      libraryGrid.total,
    ],
  );

  const openPreview = useCallback((photoId: string, flatIndex?: number) => {
    const photo = resolvePhotoById(photoId);
    const viewId = primaryLivePhotoViewId(photo, resolvePhotoById) ?? photoId;
    setPreviewPhotoId(viewId);
    if (flatIndex != null && flatIndex >= 0) setPreviewFlatIndex(flatIndex);
    setPreviewPanelOpen(true);
    updateLayoutPrefs({ previewPanelOpen: true });
  }, [resolvePhotoById]);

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

  const similarDistances = useMemo(() => {
    if (!similarFilter) return undefined;
    return new Map(similarFilter.matchIds.map((m) => [m.id, m.distance]));
  }, [similarFilter]);

  useEffect(() => {
    if (lookupLoading) return;
    const sortedIds = librarySortedIdsRef.current;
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
  ]);

  useEffect(() => {
    if (lookupLoading) return;
    const removed = removedFromLibraryRef.current;
    if (removed.size === 0) return;
    setSelectedIds((prev) => {
      const next = new Set([...prev].filter((id) => !removed.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [lookupPhotosById, lookupLoading]);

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
    return registerHandlers({
      queueLibrarySyncDelta,
      invalidateReviewStats: scheduleReviewStatsInvalidation,
      bootstrapLibraryGrid: () => {
        void (async () => {
          const ok = await confirmBeforeFullRefresh(
            'bootstrap',
            'A folder scan finished. Refresh the library grid to show new or updated photos.',
          );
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
      ensurePreviewPhotoAtIndex: (sessionKey, photoId, flatIndex) => {
        if (sessionKey !== LIBRARY_SESSION_KEY) return;
        ensurePreviewPhotoAtIndex(photoId, flatIndex);
      },
      handleEditorSaved,
      handlePhotoMetadataSaved,
    });
  }, [
    registerHandlers,
    queueLibrarySyncDelta,
    scheduleReviewStatsInvalidation,
    libraryGrid.bootstrap,
    confirmBeforeFullRefresh,
    syncPreviewToSelection,
    ensurePreviewPhotoAtIndex,
    handleEditorSaved,
    handlePhotoMetadataSaved,
  ]);

  useEffect(
    () => () => {
      if (libraryDeltaTimerRef.current) clearTimeout(libraryDeltaTimerRef.current);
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
      if (effectiveMediaKind(photo) !== 'photo' || similarLoading) return;
      setSimilarLoading(true);
      try {
        const locationIds =
          locationFilter === 'all'
            ? (settings?.locations.map((l) => l.id) ?? [])
            : [locationFilter];
        const result = await api.findSimilar(photo.id, {
          threshold: DEFAULT_SIMILAR_THRESHOLD,
          locationIds,
          excludeExact: true,
        });
        const anchor = resolvePhotoById(result.anchorId);
        const similarIds = [result.anchorId, ...result.matches.map((m) => m.id)];
        setSimilarFilter({
          anchorId: result.anchorId,
          anchorName: anchor?.name ?? photo.name,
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

  const applySearchHubState = useCallback(
    (state: LibrarySearchState) => {
      setSimilarFilter(null);
      applyLibrarySearchState(state);
      if (state.locationIds?.length === 1) {
        setLocationFilter(state.locationIds[0]!);
        goToLibrary(state.locationIds[0], undefined);
      } else if (state.locationIds && state.locationIds.length > 1) {
        setLocationFilter('all');
        goToLibrary('all', 'All');
      } else {
        goToLibrary(locationFilter, locationFilter === 'all' ? 'All' : undefined);
      }
    },
    [applyLibrarySearchState, setLocationFilter, goToLibrary, locationFilter],
  );

  const getAssistantContext = useCallback(
    () =>
      buildAssistantScreenContext({
        contentNavLeafId,
        locationFilter,
        locations,
        librarySearchState,
        personFilters,
        personMatch,
        tagFilters,
        hasFacesFilter,
        hideNsfwFilter,
        nsfwOnlyFilter,
        kindFilter,
        dateFromMs,
        dateToMs,
        selectedIds: selectedIds,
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
      }),
    [
      contentNavLeafId,
      locationFilter,
      locations,
      librarySearchState,
      personFilters,
      personMatch,
      tagFilters,
      hasFacesFilter,
      hideNsfwFilter,
      nsfwOnlyFilter,
      kindFilter,
      dateFromMs,
      dateToMs,
      selectedIds,
      previewPhotoId,
      lightboxPhotoId,
      editorPhoto?.id,
      similarFilter,
      aiHubTab,
      selectedPersonId,
      people,
      phoneBrowser,
      resolvePhotoById,
    ],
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
      if (modifiers.replace) {
        setSelectedIds(new Set([photo.id]));
        setSelectionAnchorId(photo.id);
        publishSelection([photo.id], photo.id, flatIndex);
        return;
      }

      if (modifiers.shift && selectionAnchorId) {
        const anchorIdx = similarFilter
          ? visiblePhotoIds.indexOf(selectionAnchorId)
          : resolvePreviewFlatIndex(selectionAnchorId);
        if (anchorIdx >= 0) {
          const start = Math.min(anchorIdx, flatIndex);
          const end = Math.max(anchorIdx, flatIndex);
          const nextIds = similarFilter
            ? visiblePhotoIds.slice(start, end + 1)
            : libraryGridPhotoIdsInFlatRange(libraryGrid.getPhotoAt, start, end);
          if (!similarFilter) void libraryGrid.ensureLoadedIndex(end);
          setSelectedIds(new Set(nextIds));
          setSelectionAnchorId(photo.id);
          publishSelection(nextIds, photo.id, flatIndex);
        } else {
          setSelectedIds(new Set([photo.id]));
          setSelectionAnchorId(photo.id);
          publishSelection([photo.id], photo.id, flatIndex);
        }
        return;
      }

      if (modifiers.ctrl) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(photo.id)) next.delete(photo.id);
          else next.add(photo.id);
          publishSelection([...next], photo.id, flatIndex);
          return next;
        });
        setSelectionAnchorId(photo.id);
        return;
      }

      setSelectedIds(new Set([photo.id]));
      setSelectionAnchorId(photo.id);
      publishSelection([photo.id], photo.id, flatIndex);
    },
    [selectionAnchorId, similarFilter, visiblePhotoIds, resolvePreviewFlatIndex, libraryGrid.getPhotoAt, libraryGrid.ensureLoadedIndex, publishSelection],
  );

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setSelectionAnchorId(null);
  }, []);

  const openSendToFolder = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setSendToFolderIds(ids);
  }, []);

  const analyzePhotos = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      startAiAnalysis({ photoIds: ids, force: true }, () => {
        invalidateReviewStats();
      });
    },
    [startAiAnalysis, invalidateReviewStats],
  );

  const repairPhoto = useCallback(
    (photoId: string) => {
      startImageRepair({ photoIds: [photoId], force: true });
    },
    [startImageRepair],
  );

  const straightenPhotos = useCallback(
    (photoIds: string[]) => {
      if (photoIds.length === 0) return;
      if (photoIds.length === 1) {
        void api.straightenPhoto(photoIds[0]!).then((result) => {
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
      startImageStraighten({ photoIds });
    },
    [startImageStraighten, showSuccess, showToast, showError],
  );

  const restoreStraightenPhoto = useCallback(
    async (photoId: string): Promise<boolean> => {
      const ok = await confirmAsync({
        message: 'Restore the original file from backup? The straightened version will be discarded.',
        destructive: true,
      });
      if (!ok) return false;
      try {
        const result = await api.restoreStraightenBackup(photoId);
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
    [showSuccess, showToast, showError],
  );

  const handlePhotosRemoved = useCallback(
    (ids: string[]) => {
      for (const id of ids) removedFromLibraryRef.current.add(id);
      void libraryGrid.applyRemove(ids);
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
    [libraryGrid.applyRemove, clearSelection, previewPhotoId, lightboxPhotoId],
  );

  const deletePhotos = useDeletePhotos({ onRemoved: handlePhotosRemoved });

  const openEditor = useCallback(async (photo: PhotoSummary) => {
    try {
      const full = await api.getPhoto(photo.id);
      setEditorPhoto(full ?? ({ ...photo, path: '' } as PhotoRecord));
    } catch {
      setEditorPhoto({ ...photo, path: '' } as PhotoRecord);
    }
  }, []);

  const openBlankEditor = useCallback(() => {
    setPreviewPhotoId(null);
    setEditorPhoto(createBlankEditorPhoto());
  }, []);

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
  const previewNavIds =
    previewIndex >= 0 ? browsePhotoIds : previewPhotoId ? [previewPhotoId] : [];
  const previewNavIndex = previewIndex >= 0 ? previewIndex : 0;
  const previewNavTotalComputed =
    !similarFilter && !navScopeIds?.length && previewFlatIndex != null
      ? libraryGrid.total
      : previewNavIds.length;
  const previewNavTotalComputedRef = useRef(previewNavTotalComputed);
  previewNavTotalComputedRef.current = previewNavTotalComputed;
  const [previewNavTotal, setPreviewNavTotal] = useState(0);
  useEffect(() => {
    if (!previewPhotoId) {
      setPreviewNavTotal(0);
      return;
    }
    setPreviewNavTotal(previewNavTotalComputedRef.current);
  }, [previewPhotoId, previewNavIndex, previewFlatIndex]);

  const personFilterLabels = useMemo(
    () =>
      personFilters.map((id) => ({
        id,
        name: people.find((p) => p.id === id)?.name ?? 'Person',
      })),
    [personFilters, people],
  );

  const hasActiveLibraryFilters = isLibrarySearchActive(librarySearchState) || similarFilter != null;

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

  const lightboxPhotoStableRef = useRef<{ id: string; photo: PhotoSummary } | undefined>();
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
      hideNsfwFilter,
      onHideNsfwFilterChange: setHideNsfwFilter,
      onClearHideNsfwFilter: () => setHideNsfwFilter(false),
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
    hideNsfwFilter,
    nsfwOnlyFilter,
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
              selectedPhotoIds={selectedIds.size > 0 ? [...selectedIds] : undefined}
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
        const toolId = tool as import('../app/nav/descriptions').ToolId;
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
