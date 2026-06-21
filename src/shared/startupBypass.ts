/**
 * TEMP: isolate startup data loading while debugging SQLite catalog migration.
 * `true` = skip that load. All skip by default — enable one flag at a time (set to false).
 *
 * RE-ENABLE ORDER — restart app after each step; confirm shell loads before next step:
 *  1. settings         — settings.json / mounted locations list
 *  2. catalogMigration — one-time JSON→SQLite catalog import (can be slow)
 *  3. locationCounts   — sidebar indexed counts per location
 *  4. libraryPhotos    — library grid + snapshot queries
 *  5. locations        — folder scans, backup reconcile, rescan empty locations
 *  6. metadata         — EXIF/GPS/search/NSFW/denormalized backfills
 *  7. people           — people list, face reconcile, review queue warm-up
 *  8. geo              — place-filter city list
 *  9. aiStatus         — AI capability + agent provider status (settings/assistant panels)
 * 10. backupUnlock      — auto-unlock saved backup passwords on startup
 * 11. httpApi           — browser-dev HTTP server on :8787 (browser tab only; Electron uses IPC)
 */
export const STARTUP_BYPASS = {
  settings: false,
  catalogMigration: false,
  locationCounts: true,
  libraryPhotos: false,
  locations: false,
  metadata: false,
  people: false,
  geo: false,
  aiStatus: false,
  backupUnlock: false,
  httpApi: false,
} as const;

export type StartupBypassKey = keyof typeof STARTUP_BYPASS;

export function bypassStartupSettings(): boolean {
  return STARTUP_BYPASS.settings;
}

export function bypassStartupCatalogMigration(): boolean {
  return STARTUP_BYPASS.catalogMigration;
}

export function bypassStartupLocationCounts(): boolean {
  return STARTUP_BYPASS.locationCounts;
}

export function bypassStartupLibraryPhotos(): boolean {
  return STARTUP_BYPASS.libraryPhotos;
}

export function bypassStartupLocations(): boolean {
  return STARTUP_BYPASS.locations;
}

export function bypassStartupMetadata(): boolean {
  return STARTUP_BYPASS.metadata;
}

export function bypassStartupPeople(): boolean {
  return STARTUP_BYPASS.people;
}

export function bypassStartupGeo(): boolean {
  return STARTUP_BYPASS.geo;
}

export function bypassStartupAiStatus(): boolean {
  return STARTUP_BYPASS.aiStatus;
}

export function bypassStartupBackupUnlock(): boolean {
  return STARTUP_BYPASS.backupUnlock;
}

export function bypassStartupHttpApi(): boolean {
  return STARTUP_BYPASS.httpApi;
}

/** Keys currently allowed to load (bypass flag is false). */
export function enabledDataLoads(): StartupBypassKey[] {
  return (Object.keys(STARTUP_BYPASS) as StartupBypassKey[]).filter((key) => !STARTUP_BYPASS[key]);
}

export function startupBypassSnapshot(): Record<StartupBypassKey, boolean> {
  return { ...STARTUP_BYPASS };
}
