import type { RefreshBypassKey, RefreshBypassPubKey, RefreshBypassSubKey } from '../shared/refreshBypass';
import type { StartupBypassKey } from '../shared/startupBypass';

export interface BypassToggleRow {
  key: string;
  label: string;
  description: string;
}

export const STARTUP_BYPASS_ROWS: Array<BypassToggleRow & { key: StartupBypassKey }> = [
  {
    key: 'settings',
    label: 'Settings',
    description: 'settings.json and mounted locations list',
  },
  {
    key: 'catalogMigration',
    label: 'Catalog migration',
    description: 'One-time JSON→SQLite catalog import',
  },
  {
    key: 'locationCounts',
    label: 'Location counts',
    description: 'Sidebar indexed counts per location',
  },
  {
    key: 'libraryPhotos',
    label: 'Library photos',
    description: 'Library grid bootstrap and snapshot queries',
  },
  {
    key: 'locations',
    label: 'Locations / scan',
    description: 'Folder scans, backup reconcile, rescan empty locations',
  },
  {
    key: 'metadata',
    label: 'Metadata backfill',
    description: 'EXIF, GPS, search, NSFW, and denormalized backfills',
  },
  {
    key: 'people',
    label: 'People',
    description: 'People list, face reconcile, review queue warm-up',
  },
  {
    key: 'geo',
    label: 'Geo / places',
    description: 'Place-filter city list',
  },
  {
    key: 'aiStatus',
    label: 'AI status',
    description: 'AI capability and agent provider status',
  },
  {
    key: 'backupUnlock',
    label: 'Backup unlock',
    description: 'Auto-unlock saved backup passwords on startup',
  },
  {
    key: 'httpApi',
    label: 'HTTP API',
    description: 'Browser-dev HTTP server on :8787',
  },
];

export const REFRESH_PUB_ROWS: Array<BypassToggleRow & { key: RefreshBypassPubKey }> = [
  {
    key: 'photosChangedPub',
    label: 'photos:changed',
    description: 'Deliver photos:changed from server/IPC to client subscribers',
  },
  {
    key: 'settingsChangedPub',
    label: 'settings:changed',
    description: 'Deliver settings:changed to settings query invalidation',
  },
  {
    key: 'aiProgressPub',
    label: 'ai:progress',
    description: 'Deliver AI progress events to photo/AI cache sync',
  },
  {
    key: 'reviewEventsPub',
    label: 'Review events',
    description: 'review:delta, review:ready, cluster:progress direct subscriptions',
  },
];

export const REFRESH_SUB_ROWS: Array<BypassToggleRow & { key: RefreshBypassSubKey }> = [
  {
    key: 'photoCatalogSync',
    label: 'Photo catalog sync',
    description: 'usePhotoCacheSync → syncPhotos and React Query cache patch',
  },
  {
    key: 'libraryGridRefresh',
    label: 'Library grid refresh',
    description: 'applyLibrarySyncDelta on catalog deltas',
  },
  {
    key: 'aiDataSync',
    label: 'AI data sync',
    description: 'syncAiData patches from ai:progress',
  },
  {
    key: 'locationCounts',
    label: 'Location counts refresh',
    description: 'Invalidate sidebar counts on photos:changed',
  },
  {
    key: 'reviewStats',
    label: 'Review stats',
    description: 'Review badge stats invalidation',
  },
  {
    key: 'people',
    label: 'People list',
    description: 'PeoplePanel list invalidation',
  },
  {
    key: 'personDetailPhotos',
    label: 'Person detail photos',
    description: 'PersonDetailPane grid bootstrap on photos:changed',
  },
  {
    key: 'reviewQueue',
    label: 'Review queue',
    description: 'ReviewPanel background queue reload',
  },
  {
    key: 'faceOverlay',
    label: 'Face overlay',
    description: 'FaceOverlay analysis reload',
  },
  {
    key: 'settings',
    label: 'Settings refetch',
    description: 'settings:changed → invalidate settings query',
  },
  {
    key: 'gridBootstrap',
    label: 'Grid bootstrap',
    description: 'Patchable store initial bootstrap and refreshBootstrap',
  },
  {
    key: 'gridWindowFetch',
    label: 'Grid window fetch',
    description: 'Patchable store lazy page fetch while scrolling',
  },
  {
    key: 'gridEviction',
    label: 'Grid eviction',
    description: 'Patchable store window eviction after scroll',
  },
  {
    key: 'sourceScanBootstrap',
    label: 'Post-scan bootstrap',
    description: 'Library grid bootstrap when source scan completes',
  },
  {
    key: 'gridSelection',
    label: 'Grid selection',
    description: 'Selection → preview sync and selected-photo lookup fetch',
  },
  {
    key: 'previewPanel',
    label: 'Preview panel',
    description: 'Preview pane loads (photo path, edits, faces, ensure-loaded index)',
  },
];

export const REFRESH_BYPASS_ROWS: Array<BypassToggleRow & { key: RefreshBypassKey }> = [
  ...REFRESH_PUB_ROWS,
  ...REFRESH_SUB_ROWS,
];
