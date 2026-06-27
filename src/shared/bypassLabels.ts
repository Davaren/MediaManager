import {
  STARTUP_DATA_LOAD_ORDER,
  type StartupBypassKey,
} from '../shared/startupBypass';
import {
  moduleOwnerLabel,
  STARTUP_LOAD_OWNER,
  type ModuleOwnerId,
} from '../shared/moduleLayout';

export interface DataLoadToggleRow {
  key: StartupBypassKey;
  order: number;
  label: string;
  description: string;
  /** Owning module or layer (modular layout). */
  owner: ModuleOwnerId;
  ownerLabel: string;
  /** Load only runs at process startup; toggle takes effect after app restart. */
  requiresRestart?: boolean;
}

const DATA_LOAD_ROW_BY_KEY: Record<StartupBypassKey, Omit<DataLoadToggleRow, 'key' | 'order'>> = {
  settings: {
    label: 'Settings',
    description: 'settings.json and mounted locations list',
  },
  locationCounts: {
    label: 'Location counts',
    description: 'Sidebar indexed counts per location',
  },
  libraryPhotos: {
    label: 'Library photos',
    description: 'Library grid bootstrap and snapshot queries',
  },
  locations: {
    label: 'Locations / scan',
    description: 'Folder scans, backup reconcile, rescan empty locations',
    requiresRestart: true,
  },
  metadata: {
    label: 'Metadata backfill',
    description: 'EXIF, GPS, search, NSFW, and denormalized backfills',
    requiresRestart: true,
  },
  thumbPregen: {
    label: 'Thumbnail pregen',
    description: 'Background thumbnail generation for uncached media',
    requiresRestart: true,
  },
  people: {
    label: 'People',
    description: 'People list, face reconcile, review queue warm-up',
    requiresRestart: true,
  },
  geo: {
    label: 'Geo / places',
    description: 'Place-filter city list',
  },
  aiStatus: {
    label: 'AI status',
    description: 'AI capability and agent provider status',
  },
  backupUnlock: {
    label: 'Backup unlock',
    description: 'Auto-unlock saved backup passwords on startup',
    requiresRestart: true,
  },
  httpApi: {
    label: 'HTTP API',
    description: 'Browser-dev HTTP server on :8787',
    requiresRestart: true,
  },
};

/** Startup data loads in recommended enable order (for debug UI). */
export const STARTUP_DATA_LOAD_ROWS: DataLoadToggleRow[] = STARTUP_DATA_LOAD_ORDER.map((key, index) => {
  const owner = STARTUP_LOAD_OWNER[key];
  return {
    key,
    order: index + 1,
    owner,
    ownerLabel: moduleOwnerLabel(owner),
    ...DATA_LOAD_ROW_BY_KEY[key],
  };
});
