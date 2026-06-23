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
