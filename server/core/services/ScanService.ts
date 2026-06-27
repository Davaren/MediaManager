import * as crypto from 'crypto';
import * as path from 'path';
import type {
  AnalyzeOptions,
  AnalyzeResult,
  LocationStatus,
  LocationCounts,
  ManagedLocation,
  PhotoMetadata,
  PhotoMetadataUpdate,
  PhotoRecord,
  ScanProgress,
  Settings,
  ThemePreference,
  AiSettings,
} from '../../../src/shared/types';
import { DEFAULT_AI_SETTINGS } from '../../../src/shared/types';
import { normalizeAiSettings } from '../ai/aiSettingsMigration';
import { hasEdits, listEditedPhotoIds } from '../edits';
import { enrichSummary } from '../ai/queryFilter';
import { toSummary } from '../photosQuery';
import { normalizePathForCompare } from '../pathNormalize';
import { scanLocation, formatScanFolder } from '../scanner';
import { yieldEventLoop } from '../asyncUtils';
import {
  purgeLocationFileArtifactsSync,
} from '../artifacts/purge';
import { scheduleThumbPregenForLocation } from '../thumbPregen';
import { runGeocodeJob } from '../geo/geocodeJob';
import { invalidateQuerySnapshots } from '../querySnapshot';
import {
  canAddAsFolder,
  detectLocationKind,
  discoverNestedBackupsAsync,
  isBackupLocation,
  isDirectBackupRoot,
  isReadOnlyLocation,
} from '../backups/detect';
import { describeMissingIosBackup } from '../backups/ios/resolveRoot';
import {
  clearBackupSession,
  getBackupSession,
  setBackupSession,
} from '../backups/session';
import {
  getBackupHandler,
  getHandlerForKindAndPath,
} from '../backups/handlers/registry';
import { buildPhoneDetectionMeta } from '../backups/phone/detectionMeta';
import { applyBackupOwnerResolution } from '../backups/resolveOwner';
import { refreshPhoneBackupRepository } from '../backups/repositories/factory';
import { isBackupEncryptionError } from '../../../src/shared/backupUnlock';
import type { IosKeybagSession } from '../backups/types';
import type { MediaManagerDeps } from './deps';

export type StartAnalysisFn = (options?: AnalyzeOptions) => Promise<AnalyzeResult>;

/** Deep-merge nested AI provider patches so partial updates cannot drop other modalities. */
function mergeAiSettingsPatch(
  current: AiSettings,
  patch: Partial<AiSettings>,
): Partial<AiSettings> {
  const merged: Partial<AiSettings> = { ...patch };

  if (patch.aiModalityProviders) {
    merged.aiModalityProviders = {
      ...current.aiModalityProviders,
      ...Object.fromEntries(
        Object.entries(patch.aiModalityProviders).map(([key, value]) => {
          if (!value) return [key, value];
          const prior =
            current.aiModalityProviders?.[key as keyof NonNullable<AiSettings['aiModalityProviders']>];
          if (value.provider) {
            return [key, { provider: { ...prior?.provider, ...value.provider } }];
          }
          return [key, { ...prior, ...value }];
        }),
      ),
    } as AiSettings['aiModalityProviders'];
  }

  if (patch.captioning) {
    const prior = current.captioning;
    merged.captioning = {
      ...prior,
      ...patch.captioning,
      provider: patch.captioning.provider
        ? { ...prior?.provider, ...patch.captioning.provider }
        : prior?.provider,
    };
  }

  return merged;
}

export class ScanService {
  private scanChains = new Map<string, Promise<void>>();
  private scanCancelIds = new Set<string>();
  /** Parent location ids with nested backups registered; emit after parent scan settles. */
  private pendingNestedDiscoveryParents = new Set<string>();
  private startAnalysis: StartAnalysisFn = async () => ({
    analyzed: 0,
    skipped: 0,
    failed: 0,
    cancelled: false,
  });

  constructor(private deps: MediaManagerDeps) {}

  setStartAnalysis(fn: StartAnalysisFn): void {
    this.startAnalysis = fn;
  }

  private wirePhoneBackupRepository(location: ManagedLocation): void {
    if (!isBackupLocation(location.kind)) return;
    try {
      refreshPhoneBackupRepository(location, this.deps.index);
    } catch {
      // handlerId may not be available until detection completes
    }
  }

  getIndexedCount(): number {
    return this.deps.repositories.catalog.count();
  }

  getRevision(): number {
    return this.deps.index.getRevision();
  }

  flush(): void {
    this.deps.index.flush();
  }

  getSettings(): Settings {
    return this.deps.settings.get();
  }

  setTheme(theme: ThemePreference): Settings {
    return this.deps.settings.update({ theme });
  }

  updateAiSettings(patch: Partial<AiSettings>): Settings {
    const current = this.deps.settings.get();
    const mergedPatch = mergeAiSettingsPatch(current.ai, patch);
    return this.deps.settings.update({
      ai: normalizeAiSettings({ ...current.ai, ...mergedPatch }),
    });
  }

  updateGeneralSettings(
    patch: Pick<
      Settings,
      'embedMetadataOnSave' | 'hideLivePhotoCompanions' | 'hideNsfw' | 'scanOnLoad' | 'preserveAppleOriginalsOnExport'
    >,
  ): Settings {
    const before = this.deps.settings.get();
    const next = this.deps.settings.update(patch);
    if (patch.hideNsfw !== undefined && patch.hideNsfw !== before.hideNsfw) {
      invalidateQuerySnapshots();
    }
    return next;
  }

  async addLocation(dir: string): Promise<Settings> {
    const resolved = path.resolve(dir);

    if (isDirectBackupRoot(resolved)) {
      const detected = detectLocationKind(resolved);
      return this.registerLocation(detected.path, detected);
    }

    const folder = canAddAsFolder(resolved);
    if (!folder) {
      const iosHint = describeMissingIosBackup(resolved);
      if (iosHint) throw new Error(iosHint);
      throw new Error(
        'Could not detect a supported backup or media folder. Choose an iOS backup folder (with Manifest.db or Manifest.mbdb), an Android .ab file, or a folder containing photos.',
      );
    }

    const settings = this.registerLocation(folder.path, folder);
    const parentLocation = settings.locations.find(
      (l) => normalizePathForCompare(l.path) === normalizePathForCompare(folder.path),
    )!;
    this.registerNestedBackupsInBackground(resolved, parentLocation.id);
    return settings;
  }

  addBackupLocation(dir: string): Settings {
    const detected = detectLocationKind(dir);
    if (detected.kind === 'folder') {
      const hint = describeMissingIosBackup(dir);
      throw new Error(
        hint ??
          'Selected path is not a phone backup. Choose an iOS backup folder (with Manifest.db) or an Android .ab file.',
      );
    }
    return this.registerLocation(detected.path, detected);
  }

  async autoUnlockSavedBackups(): Promise<Settings> {
    const current = this.deps.settings.get();
    let locations = current.locations;
    let changed = false;

    for (const loc of locations) {
      if (!loc.backupMeta?.locked) continue;
      const password = this.deps.passwordStore.get(loc.id);
      if (!password) continue;
      try {
        await this.applyBackupUnlock(loc, password);
        locations = locations.map((l) =>
          l.id === loc.id
            ? {
                ...l,
                backupMeta: { ...l.backupMeta, locked: false, encrypted: true },
              }
            : l,
        );
        changed = true;
        this.enqueueScan(locations.find((l) => l.id === loc.id)!);
      } catch {
        this.deps.passwordStore.remove(loc.id);
      }
    }

    return changed ? this.deps.settings.update({ locations }) : current;
  }

  async unlockLocation(
    id: string,
    password: string,
    rememberPassword = false,
  ): Promise<Settings> {
    const current = this.deps.settings.get();
    const location = current.locations.find((l) => l.id === id);
    if (!location) throw new Error('Location not found');
    if (!isBackupLocation(location.kind)) throw new Error('This location is not a phone backup.');

    await this.applyBackupUnlock(location, password);

    if (rememberPassword) {
      this.deps.passwordStore.save(id, password);
    } else {
      this.deps.passwordStore.remove(id);
    }

    const locations = current.locations.map((l) =>
      l.id === id
        ? {
            ...l,
            backupMeta: { ...l.backupMeta, locked: false, encrypted: true },
          }
        : l,
    );
    const updated = this.deps.settings.update({ locations });
    const unlocked = updated.locations.find((l) => l.id === id)!;
    this.enqueueScan(unlocked);
    return updated;
  }

  hasSavedBackupPassword(id: string): boolean {
    return this.deps.passwordStore.has(id);
  }

  getLocationStatus(id: string): LocationStatus | null {
    const location = this.deps.settings.get().locations.find((l) => l.id === id);
    if (!location) return null;
    return {
      id: location.id,
      kind: location.kind ?? 'folder',
      label: location.label,
      locked: location.backupMeta?.locked ?? false,
      encrypted: location.backupMeta?.encrypted ?? false,
      passwordSaved: this.deps.passwordStore.has(id),
    };
  }

  getLocationCounts(): LocationCounts {
    return this.deps.index.getLocationCounts();
  }

  isReadOnlyLocationId(id: string): boolean {
    const location = this.deps.settings.get().locations.find((l) => l.id === id);
    return isReadOnlyLocation(location?.kind);
  }

  renameLocation(id: string, label: string): Settings {
    const current = this.deps.settings.get();
    if (!current.locations.some((l) => l.id === id)) {
      throw new Error('Location not found');
    }
    const trimmed = label.trim();
    return this.deps.settings.update({
      locations: current.locations.map((l) =>
        l.id === id
          ? {
              ...l,
              label: trimmed || undefined,
              ...(isBackupLocation(l.kind)
                ? {
                    backupMeta: {
                      ...l.backupMeta,
                      autoLabel: undefined,
                      labelCustomized: true,
                    },
                  }
                : {}),
            }
          : l,
      ),
    });
  }

  removeLocation(id: string, options?: { purgeArtifacts?: boolean }): Settings {
    const { settings, index, passwordStore, emit } = this.deps;
    const current = settings.get();
    const idsToRemove = collectLocationIdsToRemove(id, current.locations);

    let beforeCount = 0;
    for (const removeId of idsToRemove) {
      beforeCount += index.getIdsByLocation(removeId).length;
      clearBackupSession(removeId);
      passwordStore.remove(removeId);
      index.removeByLocation(removeId);
    }
    const updated = settings.update({
      locations: current.locations.filter((l) => !idsToRemove.has(l.id)),
    });
    this.purgeOrphanedPhotos();
    index.flush();
    emit('photos:changed', null);
    return updated;
  }

  rescanLocation(id: string): void {
    const location = this.deps.settings.get().locations.find((l) => l.id === id);
    if (location) this.enqueueScan(location);
  }

  cancelLocationScan(id: string): void {
    this.scanCancelIds.add(id);
  }

  rescanAllLocations(): void {
    for (const location of this.deps.settings.get().locations) {
      this.enqueueScan(location);
    }
  }

  getPhoto(id: string) {
    const photo = this.deps.index.get(id);
    if (!photo) return null;
    const metadata = this.deps.metadataStore.get(id);
    return {
      ...photo,
      hasEdits: hasEdits(id),
      ...(metadata ? { metadata } : {}),
    };
  }

  getPhotoMetadata(id: string): PhotoMetadata | null {
    if (!this.deps.index.get(id)) return null;
    return this.deps.metadataStore.get(id);
  }

  updatePhotoMetadata(id: string, patch: PhotoMetadataUpdate): PhotoMetadata {
    const { index, metadataStore, emit } = this.deps;
    const photo = index.get(id);
    if (!photo) throw new Error('Photo not found');
    const metadata = metadataStore.update(id, patch, {
      treatDateAsUser: patch.dateTakenMs !== undefined && patch.dateTakenMs !== null,
    });
    index.upsert(photo, false, ['metadata']);
    emit('photos:changed', null);
    return metadata;
  }

  syncPhotos(sinceRevision: number) {
    const { index, metadataStore } = this.deps;
    const edited = listEditedPhotoIds();
    index.setHasEditsFn((id) => edited.has(id));
    index.setGetMetadataFn((id) => metadataStore.getForSummary(id));
    const delta = index.sync(sinceRevision);
    if (sinceRevision === 0 && delta.added.length === 0 && delta.updated.length === 0) {
      return {
        revision: index.getRevision(),
        added: [],
        updated: [],
        removed: [],
      };
    }
    return {
      revision: delta.revision,
      added: delta.added.map(enrichSummary),
      updated: delta.updated.map(enrichSummary),
      removed: delta.removed,
    };
  }

  getPhotoDownloadName(id: string): string | null {
    return this.deps.index.get(id)?.name ?? null;
  }

  getLocationById(locationId: string): ManagedLocation | undefined {
    return this.deps.settings.get().locations.find((l) => l.id === locationId);
  }

  getManagedLocation(id: string): ManagedLocation {
    const location = this.deps.settings.get().locations.find((l) => l.id === id);
    if (!location) throw new Error('Location not found.');
    return location;
  }

  getCandidatesByLocation(locationIds: string[]): PhotoRecord[] {
    if (locationIds.length === 0) {
      const result: PhotoRecord[] = [];
      for (const batch of this.deps.repositories.catalog.iterPhotoRecords(500, {
        orderBy: 'date-desc',
      })) {
        result.push(...batch);
      }
      return result;
    }
    const result: PhotoRecord[] = [];
    for (const locationId of locationIds) {
      this.deps.index.forEachByLocation(locationId, (p) => result.push(p));
    }
    return result;
  }

  refreshPhotosInIndex(photoIds: Iterable<string>): void {
    const { index } = this.deps;
    for (const photoId of photoIds) {
      const photo = index.get(photoId);
      if (photo) index.upsert(photo);
    }
    index.flush();
  }

  purgeOrphanedPhotos(): number {
    const active = new Set(this.deps.settings.get().locations.map((l) => l.id));
    const orphans: PhotoRecord[] = [];
    for (const batch of this.deps.repositories.catalog.iterPhotoRecords(500)) {
      for (const p of batch) {
        if (!active.has(p.locationId)) orphans.push(p);
      }
    }
    if (orphans.length === 0) return 0;
    const orphanLocationIds = new Set<string>();
    for (const photo of orphans) {
      orphanLocationIds.add(photo.locationId);
      this.deps.index.remove(photo.id);
    }
    for (const locId of orphanLocationIds) {
      purgeLocationFileArtifactsSync(locId);
    }
    this.deps.index.flush();
    return orphans.length;
  }

  /** Yields between catalog batches so startup maintenance does not block the event loop. */
  async purgeOrphanedPhotosAsync(): Promise<number> {
    const active = new Set(this.deps.settings.get().locations.map((l) => l.id));
    let removed = 0;
    const orphanLocationIds = new Set<string>();
    for (const batch of this.deps.repositories.catalog.iterPhotoRecords(500)) {
      const orphans = batch.filter((p) => !active.has(p.locationId));
      if (orphans.length > 0) {
        for (const photo of orphans) {
          orphanLocationIds.add(photo.locationId);
          this.deps.index.remove(photo.id);
          removed++;
        }
        this.deps.index.flush();
      }
      await yieldEventLoop();
    }
    for (const locId of orphanLocationIds) {
      purgeLocationFileArtifactsSync(locId);
    }
    return removed;
  }

  rescanEmptyLocationsOnStartup(): void {
    if (!this.deps.settings.get().scanOnLoad) return;
    for (const location of this.deps.settings.get().locations) {
      if (location.backupMeta?.locked) continue;
      if (this.deps.index.getIdsByLocation(location.id).length === 0) {
        this.enqueueScan(location);
      }
    }
  }

  reconcileBackupSessionsOnStartup(): void {
    const current = this.deps.settings.get();
    let changed = false;
    const locations = current.locations.map((loc) => {
      if (!isBackupLocation(loc.kind) || getBackupSession(loc.id)) return loc;
      try {
        const detected = detectLocationKind(loc.path);
        if (loc.kind === 'ios-backup') {
          const handler = getHandlerForKindAndPath(loc.kind, loc.path)!;
          void handler.initSession(loc.path, loc.id).then((session) => {
            const existing = getBackupSession(loc.id) as IosKeybagSession | undefined;
            const incoming = session as IosKeybagSession;
            if (existing?.type === 'ios' && existing.keybag && !incoming.keybag) {
              return;
            }
            setBackupSession(loc.id, session);
            this.wirePhoneBackupRepository(loc);
          });
        }
        if (detected.encrypted) {
          const passwordSaved = this.deps.passwordStore.has(loc.id);
          const locked = !passwordSaved;
          if (
            loc.backupMeta?.locked !== locked ||
            !loc.backupMeta?.encrypted
          ) {
            changed = true;
          }
          return {
            ...loc,
            backupMeta: {
              ...loc.backupMeta,
              encrypted: true,
              locked,
            },
          };
        }
        if (loc.backupMeta?.encrypted || loc.backupMeta?.locked) {
          changed = true;
          return {
            ...loc,
            backupMeta: {
              ...loc.backupMeta,
              encrypted: false,
              locked: false,
            },
          };
        }
      } catch {
        // keep location as-is if detection fails
      }
      return loc;
    });
    if (changed) this.deps.settings.update({ locations });
  }

  private emitSettingsChanged(reason?: string): void {
    if (process.env.NODE_ENV !== 'production' && reason) {
      console.debug(`[ScanService] settings:changed (${reason})`);
    }
    this.deps.emit('settings:changed', null);
  }

  private flushNestedDiscoverySettings(parentId: string): void {
    if (!this.pendingNestedDiscoveryParents.has(parentId)) return;
    if (this.scanChains.has(parentId)) return;
    this.pendingNestedDiscoveryParents.delete(parentId);
    this.emitSettingsChanged('nested-discovery');
  }

  private registerNestedBackupsInBackground(rootPath: string, parentId: string): void {
    void (async () => {
      let changed = false;
      for await (const detected of discoverNestedBackupsAsync(rootPath)) {
        const current = this.deps.settings.get();
        if (
          current.locations.some(
            (l) => normalizePathForCompare(l.path) === normalizePathForCompare(detected.path),
          )
        ) {
          continue;
        }
        this.registerLocation(detected.path, detected, parentId);
        changed = true;
      }
      if (changed) {
        this.pendingNestedDiscoveryParents.add(parentId);
        this.flushNestedDiscoverySettings(parentId);
      }
    })();
  }

  private registerLocation(
    dir: string,
    detected: ReturnType<typeof detectLocationKind>,
    parentId?: string,
  ): Settings {
    const current = this.deps.settings.get();
    const existing = current.locations.find(
      (l) => normalizePathForCompare(l.path) === normalizePathForCompare(dir),
    );
    if (existing) {
      this.enqueueScan(existing);
      return current;
    }

    const kind = detected.kind;
    const encrypted = detected.encrypted ?? false;
    const locked = isBackupLocation(kind) && encrypted;

    const location: ManagedLocation = {
      id: crypto.randomUUID(),
      path: dir,
      addedAt: Date.now(),
      ...(parentId ? { parentId } : {}),
      kind,
      label: detected.label,
      backupMeta: isBackupLocation(kind)
        ? {
            encrypted,
            deviceName: detected.deviceName,
            ownerName: detected.ownerName,
            ownerPhone: detected.ownerPhone,
            productVersion: detected.productVersion,
            lastBackupDate: detected.lastBackupDate,
            autoLabel: detected.autoLabel ?? detected.label,
            locked,
            handlerId: detected.handlerId,
          }
        : undefined,
    };

    const updated = this.deps.settings.update({ locations: [...current.locations, location] });

    if (isBackupLocation(kind)) {
      const handler = getBackupHandler(detected.handlerId!);
      if (kind === 'ios-backup') {
        void handler.initSession(dir, location.id).then((session) => {
          setBackupSession(location.id, session);
          this.wirePhoneBackupRepository(location);
          if (!locked) this.enqueueScan(location);
        });
      } else if (kind === 'android-backup' && !locked) {
        void handler.initSession(dir, location.id).then((session) => {
          setBackupSession(location.id, session);
          this.wirePhoneBackupRepository(location);
          this.enqueueScan(location);
        });
      }
    } else {
      this.enqueueScan(location);
    }

    return updated;
  }

  private async persistPhoneDetection(locationId: string): Promise<boolean> {
    const current = this.deps.settings.get();
    const location = current.locations.find((l) => l.id === locationId);
    if (!location || !isBackupLocation(location.kind)) return false;
    try {
      const detectionMeta = await buildPhoneDetectionMeta(location, this.deps.index);
      const latest = this.deps.settings.get();
      const loc = latest.locations.find((l) => l.id === locationId);
      if (!loc) return false;
      const merged: ManagedLocation = {
        ...loc,
        backupMeta: { ...loc.backupMeta, ...detectionMeta },
      };
      const ownerPatch = await applyBackupOwnerResolution(merged, this.deps.index);
      const nextLocation: ManagedLocation = {
        ...loc,
        ...(ownerPatch.label ? { label: ownerPatch.label } : {}),
        backupMeta: {
          ...loc.backupMeta,
          ...detectionMeta,
          ...ownerPatch.backupMeta,
        },
      };
      const unchanged =
        loc.label === nextLocation.label &&
        JSON.stringify(loc.backupMeta) === JSON.stringify(nextLocation.backupMeta);
      if (unchanged) return false;
      const locations = latest.locations.map((l) => (l.id !== locationId ? l : nextLocation));
      this.deps.settings.update({ locations });
      return true;
    } catch (err) {
      console.warn(`[ScanService] Phone detection metadata failed for ${locationId}:`, err);
      return false;
    }
  }

  private async applyBackupUnlock(location: ManagedLocation, password: string): Promise<void> {
    const handler = getHandlerForKindAndPath(
      location.kind,
      location.path,
      location.backupMeta?.handlerId,
    );
    if (!handler) throw new Error('No backup handler for this location.');
    const session = await handler.unlockSession(location.path, location.id, password);
    setBackupSession(location.id, session);
    this.wirePhoneBackupRepository(location);
    void this.persistPhoneDetection(location.id);
  }

  private backupRequiresPasswordUnlock(location: ManagedLocation): boolean {
    if (location.backupMeta?.encrypted) return true;
    try {
      return detectLocationKind(location.path).encrypted ?? false;
    } catch {
      return false;
    }
  }

  private markBackupLocked(locationId: string): void {
    const current = this.deps.settings.get();
    let changed = false;
    const locations = current.locations.map((loc) => {
      if (loc.id !== locationId || !isBackupLocation(loc.kind)) return loc;
      if (!this.backupRequiresPasswordUnlock(loc)) return loc;
      if (loc.backupMeta?.locked && loc.backupMeta?.encrypted) return loc;
      changed = true;
      return {
        ...loc,
        backupMeta: {
          ...loc.backupMeta,
          encrypted: true,
          locked: true,
        },
      };
    });
    if (changed) {
      this.deps.settings.update({ locations });
      this.emitSettingsChanged('backup-locked');
    }
  }

  private forwardScanProgress(p: ScanProgress): void {
    this.deps.emit('scan:progress', p);
  }

  private async runScan(location: ManagedLocation): Promise<void> {
    if (location.backupMeta?.locked) return;

    await yieldEventLoop();

    const { index, settings, emit } = this.deps;
    this.scanCancelIds.delete(location.id);
    const shouldCancel = () => this.scanCancelIds.has(location.id);
    const onProgress = (p: ScanProgress) => this.forwardScanProgress(p);
    onProgress({
      locationId: location.id,
      phase: 'indexing',
      found: 0,
      processed: 0,
      currentFolder: formatScanFolder(location.path, location.path),
    });
    const kind = location.kind ?? 'folder';
    const handler = getHandlerForKindAndPath(kind, location.path, location.backupMeta?.handlerId);
    const scanOptions = { shouldCancel };
    if (handler) {
      if (!getBackupSession(location.id)) {
        await yieldEventLoop();
        const session = await handler.initSession(location.path, location.id);
        setBackupSession(location.id, session);
        this.wirePhoneBackupRepository(location);
      }
      await yieldEventLoop();
      await handler.scan(location, index, onProgress, scanOptions);
    } else {
      const locationRoot = normalizePathForCompare(path.resolve(location.path));
      const skipPrefixes = settings
        .get()
        .locations.filter((l) => isBackupLocation(l.kind))
        .map((l) => path.resolve(l.path))
        .filter((p) => normalizePathForCompare(p).startsWith(locationRoot + path.sep));
      await scanLocation(location, index, onProgress, {
        skipPrefixes,
        shouldCancel,
      });
    }

    const cancelled = shouldCancel();
    this.scanCancelIds.delete(location.id);

    let locationMetadataChanged = false;
    if (!cancelled && handler) {
      locationMetadataChanged = await this.persistPhoneDetection(location.id);
    }

    this.deps.metadataStore.flush();
    index.flush();
    invalidateQuerySnapshots();
    emit('photos:changed', null);
    if (!cancelled && locationMetadataChanged) {
      this.emitSettingsChanged('scan-complete');
    }
    if (!cancelled) {
      scheduleThumbPregenForLocation({ index, settings }, location.id);
      const ai = normalizeAiSettings(settings.get().ai);
      if (ai.autoAnalyzeOnScan) {
        void this.startAnalysis({ locationIds: [location.id] });
      }
      if (settings.get().geo?.geoGeocodingEnabled) {
        void runGeocodeJob(settings.get().geo);
      }
    }
  }

  enqueueScan(location: ManagedLocation): void {
    const prior = this.scanChains.get(location.id) ?? Promise.resolve();
    const next = prior
      .then(() => this.runScan(location))
      .catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        if (isBackupEncryptionError(message)) {
          this.markBackupLocked(location.id);
        }
        console.error(`[ScanService] Scan failed for ${location.path}:`, err);
        this.deps.emit('scan:progress', {
          locationId: location.id,
          phase: 'error',
          found: 0,
          processed: 0,
          error: message,
        });
      })
      .finally(() => {
        if (this.scanChains.get(location.id) === next) {
          this.scanChains.delete(location.id);
        }
        this.flushNestedDiscoverySettings(location.id);
      });
    this.scanChains.set(location.id, next);
  }
}

export function collectLocationIdsToRemove(
  rootId: string,
  locations: ManagedLocation[],
): Set<string> {
  const idsToRemove = new Set<string>([rootId]);
  let foundChild = true;
  while (foundChild) {
    foundChild = false;
    for (const loc of locations) {
      if (loc.parentId && idsToRemove.has(loc.parentId) && !idsToRemove.has(loc.id)) {
        idsToRemove.add(loc.id);
        foundChild = true;
      }
    }
  }
  return idsToRemove;
}
