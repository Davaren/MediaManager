import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { applyAiPatches, applyAiToSections, applySync } from './app/useLibraryState';
import { api } from './api';
import { checkApiHealth } from './httpApiClient';
import { isBrowser, supportsOrganizeFiles, supportsAiAnalysis } from './platform';
import BackgroundTasksPanel from './components/BackgroundTasksPanel';
import { createBlankEditorPhoto } from './editor/blankDocument';
import Lightbox from './components/Lightbox';
import PhotoGrid from './components/PhotoGrid';
import PreviewPane from './components/PreviewPane';
import SendToFolderDialog from './components/SendToFolderDialog';
import BackupUnlockDialog from './components/BackupUnlockDialog';
import RemoveLocationDialog from './components/RemoveLocationDialog';
import LocationContextMenu, { type LocationContextMenuState } from './components/LocationContextMenu';
import type { PhoneBrowserState } from './components/phone/PhoneBrowserView';
import SelectionBanner from './components/SelectionBanner';
import AppToolbarActions from './components/AppToolbarActions';
import LibraryToolbar from './components/LibraryToolbar';
import ViewLoading from './components/ViewLoading';
import ViewToolbar from './components/ViewToolbar';
import { BackgroundTasksProvider, useBackgroundTasks } from './context/BackgroundTasks';
import { useDeletePhotos } from './hooks/useDeletePhotos';
import { usePhotoQuery } from './hooks/usePhotoQuery';
import { isBackupLocation, isBackupPhoto } from './backupPhotos';
import { locationDisplayName } from './format';
import { buildLocationTree, collectChildLocationIds } from './locations';
import type {
  BackgroundTask,
  GroupBy,
  KindFilter,
  PhotoRecord,
  PhotoSummary,
  Settings,
  SortMode,
  ThemePreference,
  BackupSourceFilter,
  ManagedLocation,
  PhoneMessageLink,
} from './shared/types';
import { DEFAULT_SIMILAR_THRESHOLD, DEFAULT_AI_SETTINGS } from './shared/types';
import { effectiveMediaKind } from './shared/mediaKind';
import { loadViewMode, saveViewMode, type LibraryViewMode } from './shared/viewMode';
import { loadLayoutPrefs, requestPreviewDetails, updateLayoutPrefs } from './shared/layoutPrefs';
import { resolveSlideshowScope } from './shared/slideshow';
import { extractDroppedPaths, hasFileDrop } from './dropPaths';
import { isElectron } from './platform';
import ResizeHandle from './components/ResizeHandle';
import { useResize } from './hooks/useResize';

const Editor = lazy(() => import('./components/editor/Editor'));
const DuplicateWizard = lazy(() => import('./components/DuplicateWizard'));
const OrganizeWizard = lazy(() => import('./components/OrganizeWizard'));
const AiHubPanel = lazy(() => import('./components/AiHubPanel'));
const ImageRepairWizard = lazy(() => import('./components/ImageRepairWizard'));
const PeoplePanel = lazy(() => import('./components/PeoplePanel'));
const AiSettingsPanel = lazy(() => import('./components/AiSettingsPanel'));
const PhoneBrowserView = lazy(() => import('./components/phone/PhoneBrowserView'));

type View = 'library' | 'edit' | 'duplicates' | 'repair' | 'organize' | 'analyze' | 'people' | 'ai-settings' | 'phone-browser';

const PHONE_BROWSER_HISTORY_KEY = 'mm-phone-browser';

function locationIcon(loc: ManagedLocation): string {
  if (loc.kind === 'ios-backup') return '📱';
  if (loc.kind === 'android-backup') return '🤖';
  return '📁';
}

function isDownloadableBackupPhoto(
  photo: PhotoSummary | undefined,
  locations: ManagedLocation[],
): boolean {
  return isBackupPhoto(photo, locations);
}

export default function App() {
  return (
    <BackgroundTasksProvider>
      <AppContent />
    </BackgroundTasksProvider>
  );
}

function AppContent() {
  const queryClient = useQueryClient();
  const { startAiAnalysis, startImageRepair, syncScanLocations } = useBackgroundTasks();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [photosById, setPhotosById] = useState<Map<string, PhotoSummary>>(new Map());
  const revisionRef = useRef(0);
  const aiRevisionRef = useRef(0);
  const syncRequestRef = useRef(0);
  const [view, setView] = useState<View>('library');
  const [phoneBrowser, setPhoneBrowser] = useState<PhoneBrowserState | null>(null);
  const phoneBrowserPushedRef = useRef(false);
  const [locationContextMenu, setLocationContextMenu] = useState<LocationContextMenuState | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>('date-desc');
  const [groupBy, setGroupBy] = useState<GroupBy>('none');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [backupSourceFilter, setBackupSourceFilter] = useState<BackupSourceFilter>('all');
  const [unlockQueue, setUnlockQueue] = useState<ManagedLocation[]>([]);
  const unlockTarget = unlockQueue[0] ?? null;
  const [removeLocationTarget, setRemoveLocationTarget] = useState<ManagedLocation | null>(null);
  const [locationDropActive, setLocationDropActive] = useState(false);
  const [locationDropError, setLocationDropError] = useState<string | null>(null);
  const [libraryExpanded, setLibraryExpanded] = useState(true);
  const [renamingLocationId, setRenamingLocationId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const renameInputRef = useRef<HTMLInputElement>(null);
  const locationClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null);
  const [previewPanelOpen, setPreviewPanelOpen] = useState(() => loadLayoutPrefs().previewPanelOpen);
  const [navScopeIds, setNavScopeIds] = useState<string[] | null>(null);
  const [startSlideshow, setStartSlideshow] = useState(false);
  const [lightboxSlideshowSeconds, setLightboxSlideshowSeconds] = useState(3);
  const [lightboxPhotoId, setLightboxPhotoId] = useState<string | null>(null);
  const [lightboxHighlightFaceIds, setLightboxHighlightFaceIds] = useState<string[] | undefined>();
  const [reviewBadgeCount, setReviewBadgeCount] = useState(0);
  const [reviewQueueReady, setReviewQueueReady] = useState(false);
  const [aiHubTab, setAiHubTab] = useState<'analyze' | 'review'>('analyze');
  const [aiForceReanalyze, setAiForceReanalyze] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const [sendToFolderIds, setSendToFolderIds] = useState<string[] | null>(null);
  const [editorPhoto, setEditorPhoto] = useState<PhotoRecord | null>(null);
  const [resumeTaskId, setResumeTaskId] = useState<string | null>(null);
  const [libraryViewMode, setLibraryViewMode] = useState<LibraryViewMode>(loadViewMode);
  const [similarFilter, setSimilarFilter] = useState<{
    anchorId: string;
    anchorName: string;
    matchIds: { id: string; distance: number }[];
  } | null>(null);
  const [personFilter, setPersonFilter] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [similarLoading, setSimilarLoading] = useState(false);
  const [apiConnected, setApiConnected] = useState(!isBrowser());
  const layoutPrefs = loadLayoutPrefs();
  const sidebarResize = useResize({
    initial: layoutPrefs.sidebarWidth,
    min: 200,
    max: 480,
    axis: 'horizontal',
    onCommit: (sidebarWidth) => updateLayoutPrefs({ sidebarWidth }),
  });
  const previewResize = useResize({
    initial: layoutPrefs.previewWidth,
    min: 260,
    axis: 'horizontal',
    invert: true,
    onCommit: (previewWidth) => updateLayoutPrefs({ previewWidth }),
  });

  const libraryQueryOptions = useMemo(() => {
    const locs = settings?.locations ?? [];
    const locationIds = locationFilter === 'all' ? undefined : [locationFilter];
    const photoIds = similarFilter
      ? [similarFilter.anchorId, ...similarFilter.matchIds.map((m) => m.id)]
      : undefined;
    const activeLoc = locs.find((l) => l.id === locationFilter);
    const backupSource =
      activeLoc && isBackupLocation(activeLoc) && backupSourceFilter !== 'all'
        ? backupSourceFilter
        : undefined;
    return {
      locationIds,
      kind: kindFilter,
      sort: sortMode,
      groupBy: similarFilter ? ('none' as const) : groupBy,
      photoIds,
      personIds: personFilter ? [personFilter] : undefined,
      tags: tagFilter ? [tagFilter] : undefined,
      backupSource,
    };
  }, [
    settings?.locations,
    locationFilter,
    kindFilter,
    sortMode,
    groupBy,
    similarFilter,
    personFilter,
    tagFilter,
    backupSourceFilter,
  ]);

  const libraryQueryEnabled = !isBrowser() || apiConnected;
  const {
    sections: rawSections,
    total: visibleTotal,
    hasMore: libraryHasMore,
    loading: libraryLoading,
    loadingMore: libraryLoadingMore,
    refresh: refreshLibrary,
    loadMore: loadMoreLibrary,
    setSections,
  } = usePhotoQuery(libraryQueryOptions, libraryQueryEnabled);

  const sections = useMemo(() => {
    if (!similarFilter || rawSections.length === 0) return rawSections;
    const order = new Map<string, number>();
    order.set(similarFilter.anchorId, 0);
    similarFilter.matchIds.forEach((m, i) => order.set(m.id, i + 1));
    const photos = [...rawSections.flatMap((s) => s.photos)].sort(
      (a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999),
    );
    return [{ title: `Similar to ${similarFilter.anchorName}`, photos }];
  }, [rawSections, similarFilter]);

  const syncPhotos = useCallback(async (): Promise<boolean> => {
    const requestId = ++syncRequestRef.current;
    const delta = await api.syncPhotos(revisionRef.current);
    if (requestId !== syncRequestRef.current) return false;
    revisionRef.current = delta.revision;
    const hasChanges =
      delta.removed.length > 0 || delta.updated.length > 0 || delta.added.length > 0;
    setPhotosById((prev) => applySync(prev, delta));
    return hasChanges;
  }, []);

  const syncAiData = useCallback(async () => {
    const delta = await api.syncAiData(aiRevisionRef.current);
    if (delta.updated.length === 0) return;
    aiRevisionRef.current = delta.revision;
    setPhotosById((prev) => applyAiPatches(prev, delta.updated));
    setSections((prev) => applyAiToSections(prev, delta.updated));
  }, [setSections]);

  const refreshReviewBadge = useCallback(async () => {
    if (!supportsAiAnalysis()) return;
    try {
      const stats = await api.getReviewQueueStats();
      setReviewBadgeCount(stats.badgeCount);
      setReviewQueueReady(stats.queueReady);
    } catch {
      setReviewBadgeCount(0);
      setReviewQueueReady(false);
    }
  }, []);

  useEffect(() => {
    if (!locationDropError) return;
    const timer = setTimeout(() => setLocationDropError(null), 4000);
    return () => clearTimeout(timer);
  }, [locationDropError]);

  useEffect(() => {
    if (!renamingLocationId) return;
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
  }, [renamingLocationId]);

  useEffect(() => {
    if (!isBrowser()) return;
    let cancelled = false;
    const check = async () => {
      const ok = await checkApiHealth();
      if (!cancelled) setApiConnected(ok);
    };
    void check();
    const interval = setInterval(check, 5000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (isBrowser() && !apiConnected) return;
    api.getSettings().then(setSettings);
    void (async () => {
      await syncPhotos();
      void refreshLibrary();
    })();
  }, [syncPhotos, refreshLibrary, apiConnected]);

  useEffect(() => {
    syncScanLocations(settings?.locations ?? []);
  }, [settings?.locations, syncScanLocations]);

  useEffect(() => {
    const debounceTimer = { current: null as ReturnType<typeof setTimeout> | null };
    const scheduleSync = () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      debounceTimer.current = setTimeout(() => {
        void (async () => {
          if (await syncPhotos()) void refreshLibrary();
        })();
      }, 150);
    };

    const unsubChanged = api.onPhotosChanged(() => {
      scheduleSync();
      void queryClient.invalidateQueries({ queryKey: ['photos'] });
      setReviewQueueReady(false);
      void refreshReviewBadge();
    });
    const unsubReviewReady = api.onReviewQueueReady((payload) => {
      setReviewBadgeCount(payload.badgeCount);
      setReviewQueueReady(true);
    });
    const unsubReviewDelta = api.onReviewDelta((payload) => {
      setReviewBadgeCount(payload.badgeCount);
      setReviewQueueReady(true);
    });
    const unsubClusterProgress = api.onClusterProgress((event) => {
      setReviewQueueReady(false);
      const clusterCount = event.progress.clustersReady;
      const tagCount = event.tags.length;
      setReviewBadgeCount(
        (clusterCount > 0 ? clusterCount : event.progress.total) + tagCount,
      );
    });
    const unsubAi = api.onAiProgress((p) => {
      if (p.phase === 'photo-done') void syncAiData();
    });
    return () => {
      unsubChanged();
      unsubReviewReady();
      unsubReviewDelta();
      unsubClusterProgress();
      unsubAi();
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, [syncPhotos, refreshLibrary, syncAiData, queryClient, refreshReviewBadge]);

  useEffect(() => {
    if (!apiConnected) return;
    const timer = window.setTimeout(() => {
      void refreshReviewBadge();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [apiConnected, refreshReviewBadge]);

  const theme = settings?.theme ?? 'system';
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = theme === 'system' ? (mq.matches ? 'dark' : 'light') : theme;
      document.documentElement.dataset.theme = resolved;
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  const visiblePhotoIds = useMemo(() => sections.flatMap((s) => s.photos.map((p) => p.id)), [sections]);

  const sectionPhotosById = useMemo(() => {
    const map = new Map<string, PhotoSummary>();
    for (const section of sections) {
      for (const photo of section.photos) map.set(photo.id, photo);
    }
    return map;
  }, [sections]);

  const allPhotosById = useMemo(() => {
    if (sectionPhotosById.size === 0) return photosById;
    const merged = new Map(photosById);
    for (const [id, photo] of sectionPhotosById) {
      if (!merged.has(id)) merged.set(id, photo);
    }
    return merged;
  }, [photosById, sectionPhotosById]);

  const browsePhotoIds = useMemo(
    () => (navScopeIds && navScopeIds.length > 0 ? navScopeIds : visiblePhotoIds),
    [navScopeIds, visiblePhotoIds],
  );

  const orderPhotoIds = useCallback(
    (ids: string[]) => {
      const scope = new Set(ids);
      return visiblePhotoIds.filter((id) => scope.has(id));
    },
    [visiblePhotoIds],
  );

  const startSlideshowFullscreen = useCallback(
    (startAtId: string, scopedIds: string[], slideshowSeconds = 3) => {
      if (scopedIds.length < 2) return;
      setNavScopeIds(scopedIds);
      setPreviewPhotoId(startAtId);
      setLightboxSlideshowSeconds(slideshowSeconds);
      setLightboxPhotoId(startAtId);
      setStartSlideshow(true);
    },
    [],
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

  const openPreview = useCallback((photoId: string) => {
    setPreviewPhotoId(photoId);
    setPreviewPanelOpen(true);
    updateLayoutPrefs({ previewPanelOpen: true });
  }, []);

  const openPreviewMetadata = useCallback(
    (photoId: string) => {
      requestPreviewDetails('edit');
      openPreview(photoId);
    },
    [openPreview],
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

  const openFullscreenFromPreview = useCallback((photoId: string) => {
    setLightboxPhotoId(photoId);
  }, []);

  const closeLightbox = useCallback(() => {
    setLightboxPhotoId(null);
    setLightboxHighlightFaceIds(undefined);
    setNavScopeIds(null);
    setStartSlideshow(false);
  }, []);

  const openContextPhoto = useCallback(
    (
      photoId: string,
      opts?: { highlightFaceIds?: string[]; scopePhotoIds?: string[] },
    ) => {
      if (opts?.scopePhotoIds?.length) setNavScopeIds(opts.scopePhotoIds);
      setLightboxHighlightFaceIds(opts?.highlightFaceIds);
      setLightboxPhotoId(photoId);
      setPreviewPhotoId(photoId);
    },
    [],
  );

  const similarDistances = useMemo(() => {
    if (!similarFilter) return undefined;
    return new Map(similarFilter.matchIds.map((m) => [m.id, m.distance]));
  }, [similarFilter]);

  useEffect(() => {
    if (previewPhotoId && !allPhotosById.has(previewPhotoId)) setPreviewPhotoId(null);
    if (lightboxPhotoId && !allPhotosById.has(lightboxPhotoId)) setLightboxPhotoId(null);
  }, [previewPhotoId, lightboxPhotoId, allPhotosById]);

  useEffect(() => {
    setSelectedIds((prev) => {
      const next = new Set([...prev].filter((id) => allPhotosById.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [allPhotosById]);

  const syncPreviewToSelection = useCallback(
    (photoId: string) => {
      if (!previewPanelOpen) return;
      setNavScopeIds(null);
      setStartSlideshow(false);
      setPreviewPhotoId(photoId);
    },
    [previewPanelOpen],
  );

  const locations = settings?.locations ?? [];

  const enqueueLockedBackups = useCallback((before: ManagedLocation[], after: ManagedLocation[]) => {
    const beforeIds = new Set(before.map((l) => l.id));
    const newLocked = after.filter((l) => !beforeIds.has(l.id) && l.backupMeta?.locked);
    if (newLocked.length === 0) return;
    setUnlockQueue((prev) => {
      const seen = new Set(prev.map((l) => l.id));
      const toAdd = newLocked.filter((l) => !seen.has(l.id));
      return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
    });
  }, []);

  const advanceUnlockQueue = useCallback(() => {
    setUnlockQueue((prev) => prev.slice(1));
  }, []);

  const openUnlockDialog = useCallback((loc: ManagedLocation) => {
    setUnlockQueue((prev) => {
      if (prev.some((l) => l.id === loc.id)) return prev;
      return [...prev, loc];
    });
  }, []);
  const activeLocation = locationFilter === 'all' ? null : locations.find((l) => l.id === locationFilter);
  const showBackupSourceFilter = !!activeLocation && isBackupLocation(activeLocation);

  const selectedReadOnly = useMemo(() => {
    for (const id of selectedIds) {
      const photo = allPhotosById.get(id);
      if (!photo) continue;
      if (isBackupPhoto(photo, locations)) return true;
    }
    return false;
  }, [selectedIds, allPhotosById, locations]);

  const selectedAllBackup = useMemo(() => {
    if (selectedIds.size === 0) return false;
    for (const id of selectedIds) {
      const photo = allPhotosById.get(id);
      if (!photo || !isBackupPhoto(photo, locations)) return false;
    }
    return true;
  }, [selectedIds, allPhotosById, locations]);

  const selectedHasDeletable = useMemo(() => {
    for (const id of selectedIds) {
      if (!isBackupPhoto(allPhotosById.get(id), locations)) return true;
    }
    return false;
  }, [selectedIds, allPhotosById, locations]);

  const handleViewTask = useCallback((task: BackgroundTask) => {
    setResumeTaskId(task.id);
    if (task.kind === 'dupe-scan') setView('duplicates');
    else if (task.kind === 'organize-apply') setView('organize');
    else if (task.kind === 'ai-analysis') setView('analyze');
    else if (task.kind === 'image-repair') setView('repair');
  }, []);

  const clearResumeTask = useCallback(() => setResumeTaskId(null), []);

  const handleLibraryViewMode = useCallback((mode: LibraryViewMode) => {
    setLibraryViewMode(mode);
    saveViewMode(mode);
  }, []);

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
        const anchor = photosById.get(result.anchorId);
        const similarIds = [result.anchorId, ...result.matchIds.map((m) => m.id)];
        setSimilarFilter({
          anchorId: result.anchorId,
          anchorName: anchor?.name ?? photo.name,
          matchIds: result.matches,
        });
        setNavScopeIds(similarIds);
        setView('library');
        if (!opts?.keepViewer) {
          setLightboxPhotoId(null);
          setPreviewPhotoId(result.anchorId);
        }
      } finally {
        setSimilarLoading(false);
      }
    },
    [locationFilter, settings?.locations, similarLoading, photosById],
  );

  const filterByPersonName = useCallback(async (name: string) => {
    const people = await api.listPeople();
    const person = people.find((p) => p.name === name);
    if (person) {
      setPersonFilter(person.id);
      setView('library');
    }
  }, []);

  const filterBySceneTag = useCallback((tag: string) => {
    setTagFilter(tag);
    setView('library');
  }, []);

  const openPhoneBrowser = useCallback(
    (
      location: ManagedLocation,
      opts?: { category?: PhoneBrowserState['category']; chatId?: number; highlightMessageId?: number },
    ) => {
      const fresh = locations.find((l) => l.id === location.id) ?? location;
      window.history.pushState({ [PHONE_BROWSER_HISTORY_KEY]: true }, '');
      phoneBrowserPushedRef.current = true;
      setView('phone-browser');
      setPhoneBrowser({
        location: fresh,
        category: opts?.category,
        chatId: opts?.chatId,
        highlightMessageId: opts?.highlightMessageId,
      });
    },
    [locations],
  );

  const closePhoneBrowser = useCallback(() => {
    setPhoneBrowser(null);
    setView('library');
    phoneBrowserPushedRef.current = false;
  }, []);

  useEffect(() => {
    const onPopState = () => {
      if (view === 'phone-browser' && phoneBrowser) {
        closePhoneBrowser();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [view, phoneBrowser, closePhoneBrowser]);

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
        isDownloadableBackupPhoto(allPhotosById.get(id), locations),
      );
      if (ids.length === 0) return;
      try {
        const result = await api.downloadBackupPhotos(ids);
        if (result.failed.length > 0) {
          window.alert(
            `Downloaded ${result.saved.length} item(s). ${result.failed.length} failed:\n${result.failed
              .map((f) => f.error)
              .join('\n')}`,
          );
        }
      } catch (err) {
        window.alert(err instanceof Error ? err.message : String(err));
      }
    },
    [allPhotosById, locations],
  );

  const exportPhoneBackup = useCallback(async (location: ManagedLocation) => {
    try {
      const result = await api.exportPhoneBackup(location.id);
      if (!result.rootDir) return;
      const summary = result.exported.map((e) => `${e.category}: ${e.count}`).join('\n');
      const mediaLine =
        result.media.saved > 0 || result.media.failed > 0
          ? `\n\nMedia: ${result.media.saved} saved, ${result.media.failed} failed`
          : '';
      const errorLine =
        result.errors.length > 0
          ? `\n\nWarnings:\n${result.errors.map((e) => `${e.category}: ${e.detail}`).join('\n')}`
          : '';
      window.alert(`Export complete.\n\nSaved to:\n${result.rootDir}\n\n${summary}${mediaLine}${errorLine}`);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleLocationContextMenu = useCallback(
    (e: React.MouseEvent, loc: ManagedLocation) => {
      if (!isBackupLocation(loc)) return;
      e.preventDefault();
      setLocationContextMenu({ location: loc, x: e.clientX, y: e.clientY });
    },
    [],
  );

  const handleLocationClick = useCallback(
    (loc: ManagedLocation) => {
      if (renamingLocationId === loc.id) return;
      if (locationClickTimerRef.current) clearTimeout(locationClickTimerRef.current);
      locationClickTimerRef.current = setTimeout(() => {
        if (isBackupLocation(loc)) {
          if (loc.backupMeta?.locked) {
            openUnlockDialog(loc);
          } else {
            openPhoneBrowser(loc);
          }
        } else {
          setView('library');
          setLocationFilter(loc.id);
        }
        locationClickTimerRef.current = null;
      }, 250);
    },
    [renamingLocationId, openPhoneBrowser, openUnlockDialog],
  );

  const isLocationActive = useCallback(
    (loc: ManagedLocation) =>
      (view === 'library' && locationFilter === loc.id) ||
      (view === 'phone-browser' && phoneBrowser?.location.id === loc.id),
    [view, locationFilter, phoneBrowser?.location.id],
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
        syncPreviewToSelection(photo.id);
        return;
      }

      if (modifiers.shift && selectionAnchorId) {
        const anchorIdx = visiblePhotoIds.indexOf(selectionAnchorId);
        if (anchorIdx >= 0) {
          const start = Math.min(anchorIdx, flatIndex);
          const end = Math.max(anchorIdx, flatIndex);
          setSelectedIds(new Set(visiblePhotoIds.slice(start, end + 1)));
        } else {
          setSelectedIds(new Set([photo.id]));
        }
        setSelectionAnchorId(photo.id);
        syncPreviewToSelection(photo.id);
        return;
      }

      if (modifiers.ctrl) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(photo.id)) next.delete(photo.id);
          else next.add(photo.id);
          return next;
        });
        setSelectionAnchorId(photo.id);
        syncPreviewToSelection(photo.id);
        return;
      }

      setSelectedIds(new Set([photo.id]));
      setSelectionAnchorId(photo.id);
      syncPreviewToSelection(photo.id);
    },
    [selectionAnchorId, visiblePhotoIds, syncPreviewToSelection],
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
      startAiAnalysis({ photoIds: ids, useCaptions: true, force: true }, () => {
        void syncPhotos();
      });
    },
    [startAiAnalysis, syncPhotos],
  );

  const repairPhoto = useCallback(
    (photoId: string) => {
      startImageRepair({ photoIds: [photoId], force: true }, () => {
        void syncPhotos();
      });
    },
    [startImageRepair, syncPhotos],
  );

  const deletePhotos = useDeletePhotos((ids) => {
    clearSelection();
    if (previewPhotoId && ids.includes(previewPhotoId)) setPreviewPhotoId(null);
    if (lightboxPhotoId && ids.includes(lightboxPhotoId)) setLightboxPhotoId(null);
  });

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

  const photosList = useMemo(() => [...photosById.values()], [photosById]);

  const deleteSelectedPhotos = useCallback(
    (ids: string[]) => {
      const deletable = ids.filter((id) => !isBackupPhoto(allPhotosById.get(id), locations));
      if (deletable.length > 0) deletePhotos(deletable, photosList);
    },
    [allPhotosById, locations, deletePhotos, photosList],
  );

  const hasLibraryContent = photosById.size > 0 || visibleTotal > 0;

  const sendToFolderPhotos = useMemo(() => {
    if (!sendToFolderIds) return [];
    return sendToFolderIds.map((id) => photosById.get(id)).filter((p): p is PhotoSummary => !!p);
  }, [photosById, sendToFolderIds]);

  const previewPhoto = previewPhotoId ? allPhotosById.get(previewPhotoId) : undefined;
  const previewIndex = previewPhotoId ? browsePhotoIds.indexOf(previewPhotoId) : -1;
  const previewNavIds =
    previewIndex >= 0 ? browsePhotoIds : previewPhotoId ? [previewPhotoId] : [];
  const previewNavIndex = previewIndex >= 0 ? previewIndex : 0;

  const setTheme = (t: ThemePreference) => {
    api.setTheme(t).then(setSettings);
  };

  const addLocation = (path?: string) => {
    const before = locations;
    api
      .addLocation(path)
      .then((s) => {
        setSettings(s);
        enqueueLockedBackups(before, s.locations);
        void syncPhotos();
      })
      .catch((err) => {
        setLocationDropError(err instanceof Error ? err.message : String(err));
      });
  };

  const addLocationPaths = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) {
        setLocationDropError(
          isElectron()
            ? 'Drop a folder or phone backup to add it.'
            : 'Folder drag and drop is available in the desktop app.',
        );
        return;
      }
      setLocationDropError(null);
      let latest: Settings | null = null;
      let beforeLocations = settings?.locations ?? [];
      for (const p of paths) {
        try {
          const beforeCount = latest?.locations.length ?? beforeLocations.length;
          latest = await api.addLocation(p);
          setSettings(latest);
          enqueueLockedBackups(beforeLocations, latest.locations);
          beforeLocations = latest.locations;
          if (
            latest.locations.length <= beforeCount &&
            latest.locations.some((loc) => loc.path.toLowerCase() === p.toLowerCase())
          ) {
            setLocationDropError('That location is already added.');
          }
        } catch (err) {
          setLocationDropError(err instanceof Error ? err.message : String(err));
        }
      }
      void syncPhotos();
    },
    [settings?.locations, syncPhotos, enqueueLockedBackups],
  );

  const handleLocationDragEnter = useCallback((e: React.DragEvent) => {
    if (!hasFileDrop(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    setLibraryExpanded(true);
    setLocationDropActive(true);
  }, []);

  const handleLocationDragOver = useCallback((e: React.DragEvent) => {
    if (!hasFileDrop(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    setLocationDropActive(true);
  }, []);

  const handleLocationDragLeave = useCallback((e: React.DragEvent) => {
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setLocationDropActive(false);
  }, []);

  const handleLocationDrop = useCallback(
    (e: React.DragEvent) => {
      if (!hasFileDrop(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      setLocationDropActive(false);
      void addLocationPaths(extractDroppedPaths(e.dataTransfer));
    },
    [addLocationPaths],
  );

  const handleUnlockBackup = async (password: string, rememberPassword: boolean) => {
    if (!unlockTarget) return;
    const updated = await api.unlockLocation(unlockTarget.id, password, rememberPassword);
    setSettings(updated);
    advanceUnlockQueue();
    void syncPhotos();
  };

  const confirmRemoveLocation = async (purgeArtifacts: boolean) => {
    if (!removeLocationTarget) return;
    const id = removeLocationTarget.id;
    const removedIds = new Set([id, ...collectChildLocationIds(locations, id)]);
    const s = await api.removeLocation(id, { purgeArtifacts });
    setSettings(s);
    if (removedIds.has(locationFilter)) setLocationFilter('all');
    void syncPhotos();
  };

  const startLocationRename = (loc: ManagedLocation) => {
    setRenamingLocationId(loc.id);
    setRenameDraft(locationDisplayName(loc));
  };

  const cancelLocationRename = () => {
    setRenamingLocationId(null);
    setRenameDraft('');
  };

  const commitLocationRename = () => {
    if (!renamingLocationId) return;
    const id = renamingLocationId;
    const label = renameDraft;
    setRenamingLocationId(null);
    setRenameDraft('');
    void api.renameLocation(id, label).then(setSettings);
  };

  const renderLocationItem = (loc: ManagedLocation, isChild: boolean) => (
    <div
      key={loc.id}
      className={`location-item${isChild ? ' is-child' : ''}${isLocationActive(loc) ? ' active' : ''}`}
      title={loc.path}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('.location-actions, .location-name-input')) return;
        handleLocationClick(loc);
      }}
      onContextMenu={(e) => handleLocationContextMenu(e, loc)}
    >
      <span>{locationIcon(loc)}</span>
      {renamingLocationId === loc.id ? (
        <input
          ref={renameInputRef}
          className="location-name-input"
          value={renameDraft}
          aria-label="Location name"
          onChange={(e) => setRenameDraft(e.target.value)}
          onBlur={commitLocationRename}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitLocationRename();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancelLocationRename();
            }
            e.stopPropagation();
          }}
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <span
          className="location-name"
          title="Double-click to rename"
          onDoubleClick={() => {
            if (locationClickTimerRef.current) {
              clearTimeout(locationClickTimerRef.current);
              locationClickTimerRef.current = null;
            }
            startLocationRename(loc);
          }}
        >
          {locationDisplayName(loc)}
          {loc.backupMeta?.locked ? ' (locked)' : ''}
        </span>
      )}
      <span className="location-actions">
        {loc.backupMeta?.locked && (
          <button
            className="icon-button"
            title="Unlock backup"
            onClick={() => openUnlockDialog(loc)}
          >
            🔒
          </button>
        )}
        <button
          className="icon-button"
          title="Rename"
          onClick={() => startLocationRename(loc)}
        >
          ✎
        </button>
        <button
          className="icon-button"
          title="Rescan"
          disabled={!!loc.backupMeta?.locked}
          onClick={() => api.rescanLocation(loc.id)}
        >
          ⟳
        </button>
        <button
          className="icon-button"
          title="Remove location"
          onClick={() => setRemoveLocationTarget(loc)}
        >
          ✕
        </button>
      </span>
    </div>
  );

  return (
    <div className="app-shell">
      {isBrowser() && !apiConnected && (
        <div className="api-connection-banner" role="status">
          Cannot reach the Media Manager server. Start it with{' '}
          <code>npm run dev:web</code> or <code>npm run dev:server</code>, then refresh.
        </div>
      )}
      <div className="app">
      <div className="sidebar-wrap" style={{ width: sidebarResize.size }}>
      <aside className="sidebar sidebar-main">
        <div className="sidebar-header">
          <div className="sidebar-logo">▣</div>
          <span className="sidebar-title">Media Manager</span>
        </div>

        <nav className="nav">
          <div
            className={`nav-group library-nav${locationDropActive ? ' location-drop-active' : ''}${libraryExpanded ? '' : ' is-collapsed'}`}
            onDragEnter={handleLocationDragEnter}
            onDragOver={handleLocationDragOver}
            onDragLeave={handleLocationDragLeave}
            onDrop={handleLocationDrop}
          >
            <div className={`nav-item-row${view === 'library' ? ' active' : ''}`}>
              <button
                type="button"
                className="nav-collapse-toggle"
                title={libraryExpanded ? 'Collapse locations' : 'Expand locations'}
                aria-expanded={libraryExpanded}
                aria-controls="library-locations"
                onClick={() => setLibraryExpanded((open) => !open)}
              >
                {libraryExpanded ? '▾' : '▸'}
              </button>
              <button
                type="button"
                className="nav-item-label"
                aria-current={view === 'library' ? 'page' : undefined}
                onClick={() => setView('library')}
              >
                <span>🖼️</span> Library
              </button>
              <button
                className="icon-button"
                title="Add folder"
                onClick={(e) => {
                  e.stopPropagation();
                  setLibraryExpanded(true);
                  addLocation();
                }}
              >
                +
              </button>
            </div>
            {libraryExpanded && (
              <div id="library-locations" className="nav-children">
                <div className="location-list">
              {locations.length === 0 && (
                <div className="location-empty">
                  No locations yet. Add a folder, or drag one here to browse photos.
                </div>
              )}
              {locationDropActive && (
                <div className="location-drop-hint">Drop folder to add</div>
              )}
              {locationDropError && <div className="location-drop-error">{locationDropError}</div>}
              {buildLocationTree(locations).map(({ location: loc, children }) => (
                <div key={loc.id} className="location-tree-node">
                  {renderLocationItem(loc, false)}
                  {children.length > 0 && (
                    <div className="location-children">
                      {children.map((child) => renderLocationItem(child, true))}
                    </div>
                  )}
                </div>
              ))}
                </div>
              </div>
            )}
          </div>
          {supportsAiAnalysis() && (
          <button
            className={`nav-item ${view === 'people' ? 'active' : ''}`}
            aria-current={view === 'people' ? 'page' : undefined}
            onClick={() => setView('people')}
          >
            <span>👤</span> People
          </button>
          )}
          {supportsAiAnalysis() && (
          <button
            className={`nav-item ${view === 'analyze' ? 'active' : ''}`}
            aria-current={view === 'analyze' ? 'page' : undefined}
            onClick={() => setView('analyze')}
          >
            <span>🤖</span> AI Analyzer
            {reviewBadgeCount > 0 && (
              <span
                className="nav-badge"
                title={reviewQueueReady ? undefined : 'Approximate count — full review queue still loading'}
              >
                {reviewBadgeCount}
              </span>
            )}
          </button>
          )}
          <button
            className={`nav-item ${view === 'edit' ? 'active' : ''}`}
            aria-current={view === 'edit' ? 'page' : undefined}
            onClick={() => {
              setView('edit');
              if (!editorPhoto) openBlankEditor();
            }}
          >
            <span>🎨</span> Image Editor
          </button>
          <button
            className={`nav-item ${view === 'duplicates' ? 'active' : ''}`}
            aria-current={view === 'duplicates' ? 'page' : undefined}
            onClick={() => setView('duplicates')}
          >
            <span>🧹</span> Duplicates
          </button>
          {supportsOrganizeFiles() && (
          <button
            className={`nav-item ${view === 'organize' ? 'active' : ''}`}
            aria-current={view === 'organize' ? 'page' : undefined}
            onClick={() => setView('organize')}
          >
            <span>🗂️</span> Organizer
          </button>
          )}
          <button
            className={`nav-item ${view === 'repair' ? 'active' : ''}`}
            aria-current={view === 'repair' ? 'page' : undefined}
            onClick={() => setView('repair')}
          >
            <span>🔧</span> Repair photos
          </button>
        </nav>

      </aside>

      <BackgroundTasksPanel onViewTask={handleViewTask} />

      <ResizeHandle
        axis="horizontal"
        edge="end"
        label="Resize sidebar"
        onPointerDown={sidebarResize.onPointerDown}
      />
      </div>

      <main className="content">
        {view === 'library' ? (
          <>
            <LibraryToolbar
              title={activeLocation ? locationDisplayName(activeLocation) : 'Library'}
              viewMode={libraryViewMode}
              onViewModeChange={handleLibraryViewMode}
              kindFilter={kindFilter}
              onKindFilterChange={setKindFilter}
              groupBy={groupBy}
              onGroupByChange={setGroupBy}
              sortMode={sortMode}
              onSortModeChange={setSortMode}
              previewPanel={{ open: previewPanelOpen, onToggle: togglePreviewPanel }}
              backupSourceFilter={showBackupSourceFilter ? backupSourceFilter : undefined}
              onBackupSourceFilterChange={
                showBackupSourceFilter ? setBackupSourceFilter : undefined
              }
              personFilter={personFilter}
              onClearPersonFilter={personFilter ? () => setPersonFilter(null) : undefined}
              tagFilter={tagFilter}
              onClearTagFilter={tagFilter ? () => setTagFilter(null) : undefined}
              startSlot={
                similarFilter ? (
                  <div className="similar-filter-banner">
                    <span>
                      {similarFilter.matchIds.length === 0
                        ? `No similar photos found for ${similarFilter.anchorName}`
                        : `Showing ${similarFilter.matchIds.length + 1} visually similar photos`}
                    </span>
                    <button className="button-secondary" onClick={clearSimilarFilter}>
                      Show all
                    </button>
                  </div>
                ) : selectedIds.size > 0 ? (
                  <SelectionBanner
                    count={selectedIds.size}
                    copyOnly={selectedAllBackup}
                    onSendToFolder={() => openSendToFolder([...selectedIds])}
                    onDownload={
                      selectedReadOnly ? () => void downloadBackupPhotos([...selectedIds]) : undefined
                    }
                    onDelete={
                      selectedHasDeletable
                        ? () => deleteSelectedPhotos([...selectedIds])
                        : undefined
                    }
                    onClear={clearSelection}
                  />
                ) : (
                  <span className="count-pill">
                    {visibleTotal.toLocaleString()} photo
                    {visibleTotal === 1 ? '' : 's'}
                  </span>
                )
              }
              endSlot={
                <AppToolbarActions
                  theme={theme}
                  onThemeChange={setTheme}
                  settingsActive={view === 'ai-settings'}
                  onOpenSettings={() => setView('ai-settings')}
                />
              }
            />

            {!hasLibraryContent ? (
              <div className="empty-state">
                <h2>No photos yet</h2>
                <p>
                  Add a managed location to start building your library.
                  <br />
                  Photos are indexed in place — nothing is moved or copied.
                </p>
                <button className="button-primary" onClick={() => addLocation()}>
                  Add a folder
                </button>
              </div>
            ) : (
              <div className="library-body">
                {libraryLoading && sections.length === 0 ? (
                  <div className="library-loading">Loading library…</div>
                ) : visibleTotal === 0 ? (
                  <div className="empty-state empty-state-filtered">
                    <h2>No matching media</h2>
                    <p>Nothing matches the current filters. Try a different media type or location.</p>
                  </div>
                ) : (
                  <PhotoGrid
                    sections={sections}
                    viewMode={libraryViewMode}
                    selectedPhotoId={selectionAnchorId}
                    selectedIds={selectedIds}
                    similarDistances={similarDistances}
                    hasMore={libraryHasMore && !similarFilter}
                    loadingMore={libraryLoadingMore}
                    onLoadMore={() => void loadMoreLibrary()}
                    onPreview={openPreview}
                    onEditMetadata={openPreviewMetadata}
                    onOpen={(id) => {
                      setNavScopeIds(null);
                      setStartSlideshow(false);
                      setLightboxPhotoId(id);
                    }}
                    onSelect={handlePhotoSelect}
                    onEdit={openEditor}
                    onShowSimilar={showSimilar}
                    onSendToFolder={openSendToFolder}
                    onAiAnalyze={analyzePhotos}
                    onRepair={repairPhoto}
                    onDeleteSelected={deleteSelectedPhotos}
                    onSlideshow={
                      visibleTotal > 1 || selectedIds.size > 1 ? startSlideshowFromContext : undefined
                    }
                    onViewInMessages={openMessageFromPhoto}
                    onDownloadBackup={(ids) => void downloadBackupPhotos(ids)}
                    isDownloadablePhoto={(photo) => isDownloadableBackupPhoto(photo, locations)}
                    isDeletablePhoto={(photo) => !isBackupPhoto(photo, locations)}
                  />
                )}
                {previewPanelOpen && (
                  <div className="preview-pane-wrap" style={{ width: previewResize.size }}>
                    <ResizeHandle
                      axis="horizontal"
                      edge="start"
                      label="Resize preview panel"
                      onPointerDown={previewResize.onPointerDown}
                    />
                    {previewPhoto ? (
                      <PreviewPane
                        photo={previewPhoto}
                        index={previewNavIndex}
                        total={previewNavIds.length}
                        photoIds={previewNavIds}
                        similarLoading={similarLoading}
                        similarDistance={similarDistances?.get(previewPhoto.id)}
                        highlightFaceIds={lightboxHighlightFaceIds}
                        handlers={{
                          onNavigate: (id) => setPreviewPhotoId(id),
                          onOpenFullscreen: () => openFullscreenFromPreview(previewPhoto.id),
                          onClose: closePreview,
                          onEdit: openEditor,
                          onShowSimilar: showSimilar,
                          onMetadataSaved: () => void syncPhotos(),
                          onFacesChanged: () => void syncPhotos(),
                          onViewInMessages: openMessageFromPhoto,
                          onRescanLocation: (id) => void api.rescanLocation(id),
                          onDownload: (ids) => void downloadBackupPhotos(ids),
                          onAiAnalyze: (id) => analyzePhotos([id]),
                          onSendToFolder: openSendToFolder,
                          onDelete: deleteSelectedPhotos,
                          onRepair: repairPhoto,
                          onFilterPersonByName: filterByPersonName,
                          onFilterSceneTag: filterBySceneTag,
                          onExport: (id) => {
                            const p = allPhotosById.get(id);
                            if (p) void openEditor(p);
                          },
                        }}
                      />
                    ) : (
                      <aside className="preview-pane preview-pane-empty">
                        <div className="preview-header">
                          <span className="preview-filename">Preview</span>
                          <button className="icon-button" title="Close preview" onClick={closePreview}>
                            ✕
                          </button>
                        </div>
                        <p className="preview-empty-message">Select a photo to preview</p>
                      </aside>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        ) : view === 'phone-browser' && phoneBrowser ? (
          <Suspense fallback={<ViewLoading />}>
            <PhoneBrowserView
            state={phoneBrowser}
            onExportBackup={exportPhoneBackup}
            toolbarActions={
              <AppToolbarActions
                theme={theme}
                onThemeChange={setTheme}
                settingsActive={view === 'ai-settings'}
                onOpenSettings={() => setView('ai-settings')}
              />
            }
            onOpenPhoto={(id) => {
              setNavScopeIds(null);
              setLightboxPhotoId(id);
            }}
            cameraRollActions={{
              locations,
              onOpenLightbox: (id, scopeIds) => {
                setNavScopeIds(scopeIds);
                setLightboxPhotoId(id);
              },
              onStartSlideshow: startSlideshowFullscreen,
              onEdit: openEditor,
              onShowSimilar: showSimilar,
              similarLoading,
              onSendToFolder: openSendToFolder,
              onAiAnalyze: analyzePhotos,
              onDownloadBackup: (ids) => void downloadBackupPhotos(ids),
              onViewInMessages: openMessageFromPhoto,
              onFacesChanged: () => void syncPhotos(),
            }}
          />
          </Suspense>
        ) : view === 'edit' ? (
          !editorPhoto ? (
            <div className="empty-state">
              <h2>Image Editor</h2>
              <p>Create a new blank canvas or open an image from the File menu.</p>
              <button type="button" className="button-primary" onClick={openBlankEditor}>
                New image
              </button>
            </div>
          ) : null
        ) : view === 'organize' ? (
          <>
            <ViewToolbar
              title="Organize"
              theme={theme}
              onThemeChange={setTheme}
              settingsActive={view === 'ai-settings'}
              onOpenSettings={() => setView('ai-settings')}
            />
            <Suspense fallback={<ViewLoading />}>
              <OrganizeWizard
              locations={locations}
              resumeTaskId={resumeTaskId}
              onResumeConsumed={clearResumeTask}
            />
            </Suspense>
          </>
        ) : view === 'analyze' ? (
          <>
            <ViewToolbar
              title="AI"
              theme={theme}
              onThemeChange={setTheme}
              settingsActive={view === 'ai-settings'}
              onOpenSettings={() => setView('ai-settings')}
            />
            {settings && (
              <Suspense fallback={<ViewLoading />}>
                <AiHubPanel
                  locations={locations}
                  selectedPhotoIds={selectedIds.size > 0 ? [...selectedIds] : undefined}
                  settings={{ ...DEFAULT_AI_SETTINGS, ...settings.ai }}
                  activeTab={aiHubTab}
                  onTabChange={setAiHubTab}
                  forceReanalyze={aiForceReanalyze}
                  onForceReanalyzeChange={setAiForceReanalyze}
                  reviewBadgeCount={reviewBadgeCount}
                  onPhotosChanged={() => {
                    void syncPhotos();
                    void refreshReviewBadge();
                  }}
                  onSettingsUpdated={(ai) => setSettings((s) => (s ? { ...s, ai } : s))}
                  onOpenPhoto={openContextPhoto}
                  resumeTaskId={resumeTaskId}
                  onResumeConsumed={clearResumeTask}
                />
              </Suspense>
            )}
          </>
        ) : view === 'people' ? (
          <>
            <ViewToolbar
              title="People"
              theme={theme}
              onThemeChange={setTheme}
              settingsActive={view === 'ai-settings'}
              onOpenSettings={() => setView('ai-settings')}
            />
            <Suspense fallback={<ViewLoading />}>
              <PeoplePanel
              personFilter={personFilter}
              onFilterPerson={(id) => {
                setPersonFilter(id);
                if (id) setView('library');
              }}
              onPhotosChanged={() => {
                void syncPhotos();
                void refreshReviewBadge();
              }}
              onNavigateReview={() => {
                setAiHubTab('review');
                setView('analyze');
              }}
              onOpenPhoto={openContextPhoto}
            />
            </Suspense>
          </>
        ) : view === 'ai-settings' ? (
          <>
            <ViewToolbar
              title="AI settings"
              theme={theme}
              onThemeChange={setTheme}
              settingsActive
              onOpenSettings={() => setView('ai-settings')}
            />
            {settings && (
              <Suspense fallback={<ViewLoading />}>
                <AiSettingsPanel
                  settings={{ ...DEFAULT_AI_SETTINGS, ...settings.ai }}
                  onUpdated={(ai) => setSettings((s) => (s ? { ...s, ai } : s))}
                />
              </Suspense>
            )}
          </>
        ) : view === 'repair' ? (
          <>
            <ViewToolbar
              title="Repair photos"
              theme={theme}
              onThemeChange={setTheme}
              settingsActive={view === 'ai-settings'}
              onOpenSettings={() => setView('ai-settings')}
            />
            <Suspense fallback={<ViewLoading />}>
              <ImageRepairWizard
              locations={locations}
              onPhotosChanged={() => void syncPhotos()}
              resumeTaskId={resumeTaskId}
              onResumeConsumed={clearResumeTask}
            />
            </Suspense>
          </>
        ) : (
          <>
            <ViewToolbar
              title="Duplicate removal"
              theme={theme}
              onThemeChange={setTheme}
              settingsActive={view === 'ai-settings'}
              onOpenSettings={() => setView('ai-settings')}
            />
            <Suspense fallback={<ViewLoading />}>
              <DuplicateWizard
              locations={locations}
              photosById={photosById}
              onPhotosChanged={() => void syncPhotos()}
              resumeTaskId={resumeTaskId}
              onResumeConsumed={clearResumeTask}
              onEdit={openEditor}
              onShowSimilar={showSimilar}
              similarLoading={similarLoading}
              onAiAnalyze={analyzePhotos}
              onDownload={(ids) => void downloadBackupPhotos(ids)}
              onViewInMessages={openMessageFromPhoto}
            />
            </Suspense>
          </>
        )}
      </main>

      {lightboxPhotoId && !editorPhoto && (
        <Lightbox
          photoIds={browsePhotoIds}
          photoId={lightboxPhotoId}
          photosById={allPhotosById}
          similarLoading={similarLoading}
          similarDistance={similarDistances?.get(lightboxPhotoId)}
          highlightFaceIds={lightboxHighlightFaceIds}
          autoStartSlideshow={startSlideshow}
          onSlideshowStarted={() => setStartSlideshow(false)}
          initialSlideshowSeconds={lightboxSlideshowSeconds}
          handlers={{
            onNavigate: (id) => {
              setLightboxPhotoId(id);
              setPreviewPhotoId(id);
            },
            onClose: closeLightbox,
            onEdit: openEditor,
            onShowSimilar: showSimilar,
            onFacesChanged: () => void syncPhotos(),
            onViewInMessages: openMessageFromPhoto,
            onRescanLocation: (id) => void api.rescanLocation(id),
            onDownload: (ids) => void downloadBackupPhotos(ids),
            onAiAnalyze: (id) => analyzePhotos([id]),
            onSendToFolder: openSendToFolder,
            onDelete: deleteSelectedPhotos,
            onRepair: repairPhoto,
            onMetadataSaved: () => void syncPhotos(),
            onFilterPersonByName: filterByPersonName,
            onFilterSceneTag: filterBySceneTag,
            onExport: (id) => {
              const p = allPhotosById.get(id);
              if (p) void openEditor(p);
            },
          }}
        />
      )}

      {editorPhoto && (
        <Suspense fallback={<ViewLoading />}>
          <Editor
            photo={editorPhoto}
            onClose={() => setEditorPhoto(null)}
            onSaved={() => void syncPhotos()}
          />
        </Suspense>
      )}

      {sendToFolderPhotos.length > 0 && (
        <SendToFolderDialog
          photos={sendToFolderPhotos}
          locations={locations}
          onClose={() => setSendToFolderIds(null)}
          onMoved={clearSelection}
        />
      )}

      {unlockTarget && (
        <BackupUnlockDialog
          label={locationDisplayName(unlockTarget)}
          onUnlock={handleUnlockBackup}
          onClose={advanceUnlockQueue}
        />
      )}

      {removeLocationTarget && (
        <RemoveLocationDialog
          location={removeLocationTarget}
          nestedBackups={locations.filter((l) => l.parentId === removeLocationTarget.id)}
          onConfirm={confirmRemoveLocation}
          onClose={() => setRemoveLocationTarget(null)}
        />
      )}

      {locationContextMenu && (
        <LocationContextMenu
          state={locationContextMenu}
          onClose={() => setLocationContextMenu(null)}
          onOpenPhoneBrowser={(loc) => openPhoneBrowser(loc)}
          onExportBackup={(loc) => void exportPhoneBackup(loc)}
        />
      )}
    </div>
    </div>
  );
}
