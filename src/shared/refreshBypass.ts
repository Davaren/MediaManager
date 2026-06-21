import { createMutableBypass } from './bypassState';

/**
 * TEMP: isolate reactive data refreshes while debugging repeat reload loops.
 * `true` = skip that refresh path. Default `false` = normal behavior.
 *
 * Publishers (pub) — gate event delivery before subscribers run.
 * Subscribers (sub) — gate individual refresh handlers.
 *
 * RE-ENABLE ORDER — toggle one bypass off at a time; scroll library ~30s between steps:
 *  1. photoCatalogSync    — usePhotoCacheSync: syncPhotos + React Query cache patch
 *  2. libraryGridRefresh  — applyLibrarySyncDelta on catalog deltas
 *  3. aiDataSync          — usePhotoCacheSync: ai:progress → syncAiData
 *  4. locationCounts      — sidebar location indexed counts invalidation
 *  5. reviewStats         — review badge stats invalidation
 *  6. people              — PeoplePanel list invalidation
 *  7. personDetailPhotos  — PersonDetailPane grid bootstrap on photos:changed
 *  8. reviewQueue         — ReviewPanel background queue reload
 *  9. faceOverlay         — FaceOverlay analysis reload
 * 10. settings            — settings:changed → refetch settings
 * 11. gridBootstrap       — patchable store initial bootstrap / refreshBootstrap
 * 12. gridWindowFetch     — patchable store lazy page fetch while scrolling
 * 13. gridEviction        — patchable store window eviction after scroll
 * 14. sourceScanBootstrap — library grid bootstrap when source scan completes
 * 15. gridSelection       — selection → preview sync, lookup fetch, ensure-loaded for preview
 * 16. previewPanel        — preview pane API loads (path, edits, faces, ensure-loaded)
 */
const DEFAULT_REFRESH_BYPASS = {
  // Publishers
  photosChangedPub: false,
  settingsChangedPub: false,
  aiProgressPub: false,
  reviewEventsPub: false,
  // Subscribers
  photoCatalogSync: false,
  libraryGridRefresh: false,
  aiDataSync: false,
  locationCounts: false,
  reviewStats: false,
  people: false,
  personDetailPhotos: false,
  reviewQueue: false,
  faceOverlay: false,
  settings: false,
  gridBootstrap: false,
  gridWindowFetch: false,
  gridEviction: false,
  sourceScanBootstrap: false,
  gridSelection: false,
  previewPanel: false,
} as const;

export type RefreshBypassKey = keyof typeof DEFAULT_REFRESH_BYPASS;
export type RefreshBypassPubKey = 'photosChangedPub' | 'settingsChangedPub' | 'aiProgressPub' | 'reviewEventsPub';
export type RefreshBypassSubKey = Exclude<RefreshBypassKey, RefreshBypassPubKey>;

const store = createMutableBypass(DEFAULT_REFRESH_BYPASS);

export function bypassRefresh(key: RefreshBypassKey): boolean {
  return store.bypass(key);
}

export function getRefreshBypass(key: RefreshBypassKey): boolean {
  return store.get(key);
}

export function setRefreshBypass(key: RefreshBypassKey, value: boolean): void {
  store.set(key, value);
}

export function setAllRefreshBypass(value: boolean): void {
  store.setAll(value);
}

export function refreshBypassSnapshot(): Record<RefreshBypassKey, boolean> {
  return store.snapshot();
}

export function refreshBypassKeys(): RefreshBypassKey[] {
  return store.keys();
}

export function bypassAllPhotoRefreshReactions(): boolean {
  return (
    store.bypass('photoCatalogSync') &&
    store.bypass('libraryGridRefresh') &&
    store.bypass('aiDataSync') &&
    store.bypass('locationCounts') &&
    store.bypass('reviewStats') &&
    store.bypass('people') &&
    store.bypass('personDetailPhotos') &&
    store.bypass('reviewQueue') &&
    store.bypass('faceOverlay') &&
    store.bypass('gridBootstrap') &&
    store.bypass('gridWindowFetch') &&
    store.bypass('gridEviction') &&
    store.bypass('sourceScanBootstrap') &&
    store.bypass('gridSelection') &&
    store.bypass('previewPanel')
  );
}

export { store as refreshBypassStore };
