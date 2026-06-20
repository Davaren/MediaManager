import * as fs from 'fs';
import type {
  PhotoChangeScope,
  PhotoMetadata,
  PhotoRecord,
  PhotoSummary,
  PhotosSyncResult,
  Settings,
} from '../../src/shared/types';
import { DEFAULT_AI_SETTINGS } from '../../src/shared/types';
import { userDataFile } from './paths';
import { mediaKind } from './scanner';
import { HashStore } from './hashStore';
import { toSummary } from './photosQuery';
import { getEditUpdatedAt } from './edits';
import { readJson, writeJsonAtomic } from '../../src/shared/jsonStore';
import { ensurePhotoRow } from './library/ensurePhotoRow';
import { useSqliteLibrary } from './library/storePlan';
import { migratedAiSettingsNeedPersist, normalizeAiSettings } from './ai/aiSettingsMigration';

const DEFAULT_SETTINGS: Settings = { theme: 'system', locations: [], ai: DEFAULT_AI_SETTINGS };

export class SettingsStore {
  private file = userDataFile('settings.json');
  private data: Settings;

  constructor() {
    this.data = readJson(this.file, DEFAULT_SETTINGS);
    const normalizedAi = normalizeAiSettings(this.data.ai);
    if (migratedAiSettingsNeedPersist(this.data.ai, normalizedAi)) {
      this.data = { ...this.data, ai: normalizedAi };
      writeJsonAtomic(this.file, this.data);
    }
  }

  get(): Settings {
    return {
      ...DEFAULT_SETTINGS,
      ...this.data,
      ai: normalizeAiSettings(this.data.ai),
    };
  }

  update(patch: Partial<Settings>): Settings {
    const nextPatch = { ...patch };
    if (nextPatch.ai) {
      nextPatch.ai = normalizeAiSettings(nextPatch.ai);
    }
    this.data = { ...this.data, ...nextPatch };
    writeJsonAtomic(this.file, this.data);
    return this.get();
  }
}

interface IndexData {
  photos: Record<string, PhotoRecord>;
  revision?: number;
}

type ChangeType = 'add' | 'update' | 'remove';

interface ChangeLogEntry {
  revision: number;
  type: ChangeType;
  id: string;
  summary?: PhotoSummary;
  changeHints?: PhotoChangeScope[];
}

export type IndexChangeEntry = ChangeLogEntry;

export type HasEditsFn = (id: string) => boolean;
export type GetMetadataFn = (id: string) => PhotoMetadata | undefined;

export class PhotoIndex {
  private file = userDataFile('index.json');
  private data: IndexData;
  private saveTimer: NodeJS.Timeout | null = null;
  private revision: number;
  private changelog: ChangeLogEntry[] = [];
  private byLocation = new Map<string, Set<string>>();
  readonly hashStore: HashStore;

  constructor(
    hashStore: HashStore,
    hasEdits: HasEditsFn = () => false,
    getMetadata: GetMetadataFn = () => undefined,
  ) {
    this.hashStore = hashStore;
    this.data = readJson(this.file, { photos: {} });
    this.revision = this.data.revision ?? 0;

    for (const photo of Object.values(this.data.photos)) {
      if (!photo.kind) photo.kind = mediaKind(photo.ext);
      this.trackLocation(photo.locationId, photo.id);
    }

    const migrated = hashStore.migrateFromRecords(
      this.data.photos as Record<string, PhotoRecord & { sha256?: string; dhash?: string }>,
    );
    hashStore.syncMetaBatch?.(
      Object.values(this.data.photos).map((photo) => ({
        photoId: photo.id,
        locationId: photo.locationId,
        size: photo.size,
        mtimeMs: photo.mtimeMs,
        kind: photo.kind,
      })),
    );
    if (migrated > 0) {
      this.flush();
    }

    // Store hasEdits fn reference for summaries — set after construction in main.
    this._hasEdits = hasEdits;
    this._getMetadata = getMetadata;
  }

  private _hasEdits: HasEditsFn = () => false;
  private _getMetadata: GetMetadataFn = () => undefined;

  setHasEditsFn(fn: HasEditsFn): void {
    this._hasEdits = fn;
  }

  setGetMetadataFn(fn: GetMetadataFn): void {
    this._getMetadata = fn;
  }

  private summaryExtras(id: string): { hasEdits: boolean; editUpdatedAt?: number; metadata?: PhotoMetadata } {
    const metadata = this._getMetadata(id);
    const hasEdits = this._hasEdits(id);
    const editUpdatedAt = hasEdits ? getEditUpdatedAt(id) : undefined;
    return {
      hasEdits,
      ...(editUpdatedAt !== undefined ? { editUpdatedAt } : {}),
      ...(metadata ? { metadata } : {}),
    };
  }

  getRevision(): number {
    return this.revision;
  }

  private trackLocation(locationId: string, id: string): void {
    let set = this.byLocation.get(locationId);
    if (!set) {
      set = new Set();
      this.byLocation.set(locationId, set);
    }
    set.add(id);
  }

  private untrackLocation(locationId: string, id: string): void {
    const set = this.byLocation.get(locationId);
    if (set) {
      set.delete(id);
      if (set.size === 0) this.byLocation.delete(locationId);
    }
  }

  private bump(
    type: ChangeType,
    id: string,
    record?: PhotoRecord,
    changeHints?: PhotoChangeScope[],
  ): void {
    this.revision++;
    const entry: ChangeLogEntry = { revision: this.revision, type, id };
    if (record && type !== 'remove') {
      entry.summary = toSummary(record, this.summaryExtras(id));
    }
    if (changeHints && changeHints.length > 0) {
      entry.changeHints = [...new Set(changeHints)];
    }
    this.changelog.push(entry);
    if (this.changelog.length > 10_000) {
      this.changelog = this.changelog.slice(-5_000);
    }
  }

  all(): PhotoRecord[] {
    return Object.values(this.data.photos);
  }

  allSummaries(): PhotoSummary[] {
    return this.all().map((p) => toSummary(p, this.summaryExtras(p.id)));
  }

  forEachByLocation(locationId: string, fn: (record: PhotoRecord) => void): void {
    const ids = this.byLocation.get(locationId);
    if (!ids) return;
    for (const id of ids) {
      const record = this.data.photos[id];
      if (record) fn(record);
    }
  }

  getIdsByLocation(locationId: string): string[] {
    return [...(this.byLocation.get(locationId) ?? [])];
  }

  getLocationCounts(): { total: number; byLocation: Record<string, number> } {
    const byLocation: Record<string, number> = {};
    for (const [locationId, ids] of this.byLocation) {
      byLocation[locationId] = ids.size;
    }
    return { total: Object.keys(this.data.photos).length, byLocation };
  }

  get(id: string): PhotoRecord | undefined {
    return this.data.photos[id];
  }

  upsert(record: PhotoRecord, skipChangelog = false, changeHints?: PhotoChangeScope[]): void {
    const existing = this.data.photos[record.id];
    if (existing && existing.locationId !== record.locationId) {
      this.untrackLocation(existing.locationId, record.id);
    }
    this.data.photos[record.id] = record;
    this.trackLocation(record.locationId, record.id);
    this.hashStore.syncMeta({
      photoId: record.id,
      locationId: record.locationId,
      size: record.size,
      mtimeMs: record.mtimeMs,
      kind: record.kind,
    });
    if (!skipChangelog) {
      this.bump(existing ? 'update' : 'add', record.id, record, changeHints);
    }
    if (useSqliteLibrary()) {
      try {
        ensurePhotoRow(record.id, record.locationId, record);
      } catch {
        // library.db may not be initialized yet during early startup
      }
    }
    this.scheduleSave();
  }

  remove(id: string, changeHints?: PhotoChangeScope[]): void {
    const existing = this.data.photos[id];
    if (existing) {
      this.untrackLocation(existing.locationId, id);
      delete this.data.photos[id];
      this.hashStore.remove(id);
      this.bump('remove', id, undefined, changeHints);
      this.scheduleSave();
    }
  }

  removeByLocation(locationId: string): void {
    const ids = this.getIdsByLocation(locationId);
    for (const id of ids) {
      delete this.data.photos[id];
      this.hashStore.remove(id);
      this.bump('remove', id);
    }
    this.byLocation.delete(locationId);
    this.scheduleSave();
  }

  sync(sinceRevision: number): PhotosSyncResult {
    const changes = this.changelog.filter((e) => e.revision > sinceRevision);
    const added: PhotoSummary[] = [];
    const updated: PhotoSummary[] = [];
    const removed: string[] = [];
    const changeHints: Partial<Record<string, PhotoChangeScope[]>> = {};
    for (const c of changes) {
      if (c.type === 'add' && c.summary) added.push(c.summary);
      else if (c.type === 'update' && c.summary) updated.push(c.summary);
      else if (c.type === 'remove') removed.push(c.id);
      if (c.changeHints && c.changeHints.length > 0) {
        changeHints[c.id] = [...new Set([...(changeHints[c.id] ?? []), ...c.changeHints])];
      }
    }
    return {
      revision: this.revision,
      added,
      updated,
      removed,
      ...(Object.keys(changeHints).length > 0 ? { changeHints } : {}),
    };
  }

  getChangesSince(sinceRevision: number): ReadonlyArray<ChangeLogEntry> {
    return this.changelog.filter((e) => e.revision > sinceRevision);
  }

  /** Debounced save so bulk scans don't rewrite the file per photo. */
  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 500);
  }

  flush(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.data.revision = this.revision;
    writeJsonAtomic(this.file, this.data);
    this.hashStore.flush();
  }
}
