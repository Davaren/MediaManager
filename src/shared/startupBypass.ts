import { createMutableBypass } from './bypassState';

/**
 * TEMP: isolate startup data loading while debugging slow startup phases.
 * `true` = skip that load. Default `false` = normal behavior.
 *
 * Boot timing logs (`[boot]` in the Electron main terminal, `[renderer] [boot]` via
 * console bridge) complement these toggles for isolating slow phases. Enabled in
 * DEV by default; set MEDIA_MANAGER_BOOT_LOG=1 for packaged builds.
 *
 * When all four core renderer milestones complete (shell, settings, locationCounts,
 * libraryPhotos), `[boot] renderer:app-load-complete` prints an app-load summary. The renderer
 * emits `renderer:app-load-complete` once shell, settings, location counts, and
 * library grid have all reported or been bypassed.
 *
 * RE-ENABLE ORDER — restart app after each step; confirm shell loads before next step:
 *  1. settings         — settings.json / mounted locations list
 *  2. locationCounts   — sidebar indexed counts per location
 *  3. libraryPhotos    — library grid + snapshot queries
 *  4. locations        — folder scans, backup reconcile, rescan empty locations
 *  5. metadata         — EXIF/GPS/search/NSFW/denormalized backfills
 *  6. thumbPregen       — background thumbnail generation for uncached media
 *  7. people           — people list, face reconcile, review queue warm-up
 *  8. geo              — place-filter city list
 *  9. aiStatus         — AI capability + agent provider status (settings/assistant panels)
 * 10. backupUnlock      — auto-unlock saved backup passwords on startup
 * 11. httpApi           — browser-dev HTTP server on :8787 (browser tab only; Electron uses IPC)
 */
const DEFAULT_STARTUP_BYPASS = {
  settings: false,
  locationCounts: false,
  libraryPhotos: false,
  /** Server maintenance: purge/reconcile/rescan locations. */
  locations: true,
  /** Server maintenance: EXIF/GPS/search/NSFW/denormalized backfills. */
  metadata: true,
  /** Server maintenance: background thumbnail pre-generation. */
  thumbPregen: true,
  /** Server maintenance: face reconcile on startup. */
  people: false,
  geo: false,
  aiStatus: false,
  /** Server maintenance: auto-unlock saved backup passwords. */
  backupUnlock: false,
  httpApi: false,
} as const;

export type StartupBypassKey = keyof typeof DEFAULT_STARTUP_BYPASS;

/** Recommended order for turning loads back on while isolating slow startup phases. */
export const STARTUP_DATA_LOAD_ORDER = [
  'settings',
  'locationCounts',
  'libraryPhotos',
  'locations',
  'metadata',
  'thumbPregen',
  'people',
  'geo',
  'aiStatus',
  'backupUnlock',
  'httpApi',
] as const satisfies readonly StartupBypassKey[];

const store = createMutableBypass(DEFAULT_STARTUP_BYPASS);

export function bypassStartupSettings(): boolean {
  return store.bypass('settings');
}

export function bypassStartupLocationCounts(): boolean {
  return store.bypass('locationCounts');
}

export function bypassStartupLibraryPhotos(): boolean {
  return store.bypass('libraryPhotos');
}

export function bypassStartupLocations(): boolean {
  return store.bypass('locations');
}

export function bypassStartupMetadata(): boolean {
  return store.bypass('metadata');
}

export function bypassStartupThumbPregen(): boolean {
  return store.bypass('thumbPregen');
}

export function bypassStartupPeople(): boolean {
  return store.bypass('people');
}

export function bypassStartupGeo(): boolean {
  return store.bypass('geo');
}

export function bypassStartupAiStatus(): boolean {
  return store.bypass('aiStatus');
}

export function bypassStartupBackupUnlock(): boolean {
  return store.bypass('backupUnlock');
}

export function bypassStartupHttpApi(): boolean {
  return store.bypass('httpApi');
}

/** True when every server-side startup maintenance job is bypassed. */
export function bypassStartupMaintenance(): boolean {
  return (
    bypassStartupLocations() &&
    bypassStartupBackupUnlock() &&
    bypassStartupPeople() &&
    bypassStartupMetadata() &&
    bypassStartupThumbPregen()
  );
}

export function getStartupBypass(key: StartupBypassKey): boolean {
  return store.get(key);
}

export function setStartupBypass(key: StartupBypassKey, value: boolean): void {
  store.set(key, value);
}

export function setAllStartupBypass(value: boolean): void {
  store.setAll(value);
}

/** Turn on the next disabled load in {@link STARTUP_DATA_LOAD_ORDER}. Returns the key enabled, or null if all are on. */
export function enableNextDataLoad(): StartupBypassKey | null {
  for (const key of STARTUP_DATA_LOAD_ORDER) {
    if (store.bypass(key)) {
      store.set(key, false);
      return key;
    }
  }
  return null;
}

export function isDataLoadEnabled(key: StartupBypassKey): boolean {
  return !store.bypass(key);
}

/** Keys currently allowed to load (bypass flag is false). */
export function enabledDataLoads(): StartupBypassKey[] {
  return startupBypassKeys().filter((key) => !store.bypass(key));
}

export function startupBypassSnapshot(): Record<StartupBypassKey, boolean> {
  return store.snapshot();
}

export function startupBypassKeys(): StartupBypassKey[] {
  return store.keys();
}

export { store as startupBypassStore };
