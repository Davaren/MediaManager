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
import { readJson, writeJsonAtomic } from '../../src/shared/jsonStore';
import { migratedAiSettingsNeedPersist, normalizeAiSettings, stripDeprecatedAiFields } from './ai/aiSettingsMigration';
import type { PhotoIndexSqlite } from './library/photoIndexSqlite';
import type { HashStore } from './hashStore';

const DEFAULT_SETTINGS: Settings = { theme: 'system', locations: [], ai: DEFAULT_AI_SETTINGS };

export class SettingsStore {
  private file = userDataFile('settings.json');
  private data: Settings;

  constructor() {
    this.data = readJson(this.file, DEFAULT_SETTINGS);
    const normalizedAi = normalizeAiSettings(this.data.ai);
    if (migratedAiSettingsNeedPersist(this.data.ai, normalizedAi)) {
      this.data = { ...this.data, ai: stripDeprecatedAiFields(normalizedAi) };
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
      nextPatch.ai = stripDeprecatedAiFields(normalizeAiSettings(nextPatch.ai));
    }
    this.data = { ...this.data, ...nextPatch };
    if (this.data.ai) {
      this.data.ai = stripDeprecatedAiFields(normalizeAiSettings(this.data.ai));
    }
    writeJsonAtomic(this.file, this.data);
    return this.get();
  }
}

export type ChangeType = 'add' | 'update' | 'remove';

export interface IndexChangeEntry {
  revision: number;
  type: ChangeType;
  id: string;
  summary?: PhotoSummary;
  changeHints?: PhotoChangeScope[];
}

export type HasEditsFn = (id: string) => boolean;
export type GetMetadataFn = (id: string) => PhotoMetadata | undefined;

/** Catalog index API — implemented by PhotoIndexSqlite. */
export interface PhotoIndex {
  readonly hashStore: HashStore;
  getRevision(): number;
  get(id: string): PhotoRecord | undefined;
  getBatch?(ids: string[]): PhotoRecord[];
  upsert(record: PhotoRecord, skipChangelog?: boolean, changeHints?: PhotoChangeScope[]): void;
  remove(id: string, changeHints?: PhotoChangeScope[]): void;
  removeByLocation(locationId: string): void;
  all(): PhotoRecord[];
  allSummaries(): PhotoSummary[];
  forEachByLocation(locationId: string, fn: (record: PhotoRecord) => void): void;
  getIdsByLocation(locationId: string): string[];
  getLocationCounts(): { total: number; byLocation: Record<string, number> };
  sync(sinceRevision: number): PhotosSyncResult;
  getChangesSince(sinceRevision: number): ReadonlyArray<IndexChangeEntry>;
  setHasEditsFn(fn: HasEditsFn): void;
  setGetMetadataFn(fn: GetMetadataFn): void;
  flush(): void;
}

export type { PhotoIndexSqlite };
