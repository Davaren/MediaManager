import { CapacitorSQLite } from '@capacitor-community/sqlite';
import type {
  HashBatchEntry,
  HashEntry,
  HashStore,
  HashUpsertOptions,
  PhotoHashMeta,
  PhotoHashRow,
} from '../../shared/hashStore.types';
import { dhashHexToInt, dhashIntToHex } from '../../shared/dhashCodec';
import type { MobilePhotoRecord } from './store';

const DB_NAME = 'mm_hashes';
const LEGACY_HASHES_KEY = 'mm-hashes';

interface LegacyMobileHashEntry {
  sha256?: string;
  dhash?: string;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS photo_hashes (
  photo_id    TEXT PRIMARY KEY,
  location_id TEXT NOT NULL,
  size        INTEGER NOT NULL,
  mtime_ms    INTEGER NOT NULL,
  kind        TEXT NOT NULL,
  sha256      TEXT,
  dhash       INTEGER
);
CREATE INDEX IF NOT EXISTS idx_sha256 ON photo_hashes(sha256) WHERE sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_dhash_bucket ON photo_hashes((dhash >> 52)) WHERE dhash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_size ON photo_hashes(size);
CREATE INDEX IF NOT EXISTS idx_location ON photo_hashes(location_id);
`;

const HASH_FLUSH_INTERVAL = 25;

function rowToEntry(row: Record<string, unknown> | undefined): HashEntry | undefined {
  if (!row) return undefined;
  const entry: HashEntry = {};
  if (typeof row.sha256 === 'string') entry.sha256 = row.sha256;
  if (row.dhash != null && row.dhash !== '') {
    entry.dhash = dhashIntToHex(Number(row.dhash));
  }
  if (!entry.sha256 && !entry.dhash) return undefined;
  return entry;
}

function rowToPhotoHashRow(row: Record<string, unknown>): PhotoHashRow {
  const entry = rowToEntry(row) ?? {};
  return {
    photoId: String(row.photo_id),
    locationId: String(row.location_id),
    size: Number(row.size),
    mtimeMs: Number(row.mtime_ms),
    kind: String(row.kind),
    ...entry,
  };
}

export class MobileHashStore implements HashStore {
  private initialized = false;
  private writesSinceFlush = 0;

  async init(): Promise<void> {
    if (this.initialized) return;
    try {
      await CapacitorSQLite.initWebStore();
    } catch {
      /* native platforms */
    }
    await CapacitorSQLite.createConnection({
      database: DB_NAME,
      encrypted: false,
      mode: 'no-encryption',
      version: 1,
    });
    await CapacitorSQLite.open({ database: DB_NAME });
    await CapacitorSQLite.execute({ database: DB_NAME, statements: SCHEMA_SQL });
    await this.migrateLegacyJsonIfNeeded();
    this.initialized = true;
  }

  private async migrateLegacyJsonIfNeeded(): Promise<void> {
    const { Preferences } = await import('@capacitor/preferences');
    const { value } = await Preferences.get({ key: LEGACY_HASHES_KEY });
    if (!value) return;

    let legacy: Record<string, LegacyMobileHashEntry> = {};
    try {
      legacy = JSON.parse(value) as Record<string, LegacyMobileHashEntry>;
    } catch {
      await Preferences.remove({ key: LEGACY_HASHES_KEY });
      return;
    }

    for (const [photoId, entry] of Object.entries(legacy)) {
      if (!entry.sha256 && !entry.dhash) continue;
      const dhashInt = entry.dhash ? Number(dhashHexToInt(entry.dhash)) : null;
      await CapacitorSQLite.run({
        database: DB_NAME,
        statement: `INSERT INTO photo_hashes (photo_id, location_id, size, mtime_ms, kind, sha256, dhash)
          VALUES (?, '', 0, 0, 'photo', ?, ?)
          ON CONFLICT(photo_id) DO UPDATE SET
            sha256 = COALESCE(excluded.sha256, photo_hashes.sha256),
            dhash = COALESCE(excluded.dhash, photo_hashes.dhash)`,
        values: [photoId, entry.sha256 ?? null, dhashInt],
      });
    }
    await Preferences.remove({ key: LEGACY_HASHES_KEY });
    await this.flush();
  }

  async syncAllPhotoMeta(photos: Record<string, MobilePhotoRecord>): Promise<void> {
    for (const photo of Object.values(photos)) {
      await this.syncMeta({
        photoId: photo.id,
        locationId: photo.locationId,
        size: photo.size,
        mtimeMs: photo.mtimeMs,
        kind: photo.kind,
      });
    }
  }

  get(id: string, meta?: Pick<PhotoHashMeta, 'size' | 'mtimeMs'>): HashEntry | undefined {
    throw new Error('Use getAsync on mobile');
  }

  async getAsync(id: string, meta?: Pick<PhotoHashMeta, 'size' | 'mtimeMs'>): Promise<HashEntry | undefined> {
    const result = await CapacitorSQLite.query({
      database: DB_NAME,
      statement: 'SELECT sha256, dhash, size, mtime_ms FROM photo_hashes WHERE photo_id = ?',
      values: [id],
    });
    const row = result.values?.[0] as Record<string, unknown> | undefined;
    if (!row) return undefined;
    if (meta) {
      if (Number(row.size) !== meta.size || Number(row.mtime_ms) !== meta.mtimeMs) {
        return undefined;
      }
    }
    return rowToEntry(row);
  }

  syncMeta(meta: PhotoHashMeta): void {
    void this.syncMetaAsync(meta);
  }

  async syncMetaAsync(meta: PhotoHashMeta): Promise<void> {
    await CapacitorSQLite.run({
      database: DB_NAME,
      statement: `INSERT INTO photo_hashes (photo_id, location_id, size, mtime_ms, kind, sha256, dhash)
        VALUES (?, ?, ?, ?, ?, NULL, NULL)
        ON CONFLICT(photo_id) DO UPDATE SET
          location_id = excluded.location_id,
          size = excluded.size,
          mtime_ms = excluded.mtime_ms,
          kind = excluded.kind`,
      values: [meta.photoId, meta.locationId, meta.size, meta.mtimeMs, meta.kind],
    });
    this.scheduleFlush();
  }

  set(id: string, entry: Partial<HashEntry>): void {
    void this.setAsync(id, entry);
  }

  async setAsync(id: string, entry: Partial<HashEntry>): Promise<void> {
    const sets: string[] = [];
    const values: unknown[] = [];
    if (entry.sha256 !== undefined) {
      sets.push('sha256 = ?');
      values.push(entry.sha256 ?? null);
    }
    if (entry.dhash !== undefined) {
      sets.push('dhash = ?');
      values.push(entry.dhash ? Number(dhashHexToInt(entry.dhash)) : null);
    }
    if (sets.length === 0) return;
    values.push(id);
    await CapacitorSQLite.run({
      database: DB_NAME,
      statement: `UPDATE photo_hashes SET ${sets.join(', ')} WHERE photo_id = ?`,
      values,
    });
    this.scheduleFlush();
  }

  upsert(id: string, patch: Partial<HashEntry>, meta: PhotoHashMeta): void {
    void this.upsertAsync(id, patch, meta);
  }

  async upsertAsync(
    id: string,
    patch: Partial<HashEntry>,
    meta: PhotoHashMeta,
    options?: HashUpsertOptions,
  ): Promise<void> {
    const dhashInt = patch.dhash ? Number(dhashHexToInt(patch.dhash)) : null;
    await CapacitorSQLite.run({
      database: DB_NAME,
      statement: `INSERT INTO photo_hashes (photo_id, location_id, size, mtime_ms, kind, sha256, dhash)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(photo_id) DO UPDATE SET
          location_id = excluded.location_id,
          size = excluded.size,
          mtime_ms = excluded.mtime_ms,
          kind = excluded.kind,
          sha256 = COALESCE(excluded.sha256, photo_hashes.sha256),
          dhash = COALESCE(excluded.dhash, photo_hashes.dhash)`,
      values: [
        id,
        meta.locationId,
        meta.size,
        meta.mtimeMs,
        meta.kind,
        patch.sha256 ?? null,
        dhashInt,
      ],
    });
    if (!options?.deferFlush) this.scheduleFlush();
  }

  async upsertBatchAsync(entries: HashBatchEntry[], options?: HashUpsertOptions): Promise<void> {
    for (const { id, patch, meta } of entries) {
      await this.upsertAsync(id, patch, meta, { deferFlush: true });
    }
    if (!options?.deferFlush) this.scheduleFlush();
  }

  async loadHashMapForCandidatesAsync(
    candidates: Array<{ id: string; size: number; mtimeMs: number }>,
  ): Promise<Map<string, HashEntry>> {
    const map = new Map<string, HashEntry>();
    if (candidates.length === 0) return map;
    const CHUNK = 500;
    for (let i = 0; i < candidates.length; i += CHUNK) {
      const chunk = candidates.slice(i, i + CHUNK);
      const placeholders = chunk.map(() => '?').join(',');
      const result = await CapacitorSQLite.query({
        database: DB_NAME,
        statement: `SELECT photo_id, sha256, dhash, size, mtime_ms FROM photo_hashes WHERE photo_id IN (${placeholders})`,
        values: chunk.map((c) => c.id),
      });
      const byId = new Map(
        (result.values ?? []).map((r) => [String((r as Record<string, unknown>).photo_id), r]),
      );
      for (const c of chunk) {
        const row = byId.get(c.id) as Record<string, unknown> | undefined;
        if (!row) continue;
        if (Number(row.size) !== c.size || Number(row.mtime_ms) !== c.mtimeMs) continue;
        const entry = rowToEntry(row);
        if (entry) map.set(c.id, entry);
      }
    }
    return map;
  }

  async findPhotoIdsWithDuplicateSizesAsync(locationIds: string[]): Promise<Set<string>> {
    const result = new Set<string>();
    if (locationIds.length === 0) return result;
    const placeholders = locationIds.map(() => '?').join(',');
    const rows = await CapacitorSQLite.query({
      database: DB_NAME,
      statement: `SELECT photo_id FROM photo_hashes
        WHERE location_id IN (${placeholders})
          AND size IN (
            SELECT size FROM photo_hashes
            WHERE location_id IN (${placeholders})
            GROUP BY size HAVING COUNT(*) > 1
          )`,
      values: [...locationIds, ...locationIds],
    });
    for (const row of rows.values ?? []) {
      result.add(String((row as Record<string, unknown>).photo_id));
    }
    return result;
  }

  async forEachDhashRepresentativeAsync(
    locationIds: string[],
    cb: (row: PhotoHashRow & { dhashInt: number }) => void,
  ): Promise<void> {
    if (locationIds.length === 0) return;
    const placeholders = locationIds.map(() => '?').join(',');
    const result = await CapacitorSQLite.query({
      database: DB_NAME,
      statement: `SELECT photo_id, location_id, size, mtime_ms, kind, sha256, dhash
        FROM photo_hashes
        WHERE location_id IN (${placeholders})
          AND dhash IS NOT NULL
          AND kind NOT IN ('video', 'audio')
        ORDER BY photo_id`,
      values: locationIds,
    });
    for (const row of result.values ?? []) {
      const base = rowToPhotoHashRow(row as Record<string, unknown>);
      const dhashInt = Number((row as Record<string, unknown>).dhash);
      cb({ ...base, dhashInt });
    }
  }

  remove(id: string): void {
    void this.removeAsync(id);
  }

  async removeAsync(id: string): Promise<void> {
    await CapacitorSQLite.run({
      database: DB_NAME,
      statement: 'DELETE FROM photo_hashes WHERE photo_id = ?',
      values: [id],
    });
    this.scheduleFlush();
  }

  rekey(oldId: string, newId: string): void {
    void this.rekeyAsync(oldId, newId);
  }

  async rekeyAsync(oldId: string, newId: string): Promise<void> {
    const result = await CapacitorSQLite.query({
      database: DB_NAME,
      statement: 'SELECT * FROM photo_hashes WHERE photo_id = ?',
      values: [oldId],
    });
    const row = result.values?.[0] as Record<string, unknown> | undefined;
    if (!row) return;
    await CapacitorSQLite.run({
      database: DB_NAME,
      statement: 'DELETE FROM photo_hashes WHERE photo_id = ?',
      values: [oldId],
    });
    await CapacitorSQLite.run({
      database: DB_NAME,
      statement: `INSERT INTO photo_hashes (photo_id, location_id, size, mtime_ms, kind, sha256, dhash)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      values: [
        newId,
        row.location_id,
        row.size,
        row.mtime_ms,
        row.kind,
        row.sha256 ?? null,
        row.dhash ?? null,
      ],
    });
    this.scheduleFlush();
  }

  removeByIds(ids: Iterable<string>): void {
    void this.removeByIdsAsync(ids);
  }

  async removeByIdsAsync(ids: Iterable<string>): Promise<void> {
    for (const id of ids) {
      await this.removeAsync(id);
    }
  }

  clearHashesForPhoto(id: string): void {
    void this.clearHashesForPhotoAsync(id);
  }

  async clearHashesForPhotoAsync(id: string): Promise<void> {
    await CapacitorSQLite.run({
      database: DB_NAME,
      statement: 'UPDATE photo_hashes SET sha256 = NULL, dhash = NULL WHERE photo_id = ?',
      values: [id],
    });
    this.scheduleFlush();
  }

  forEachInLocations(locationIds: string[], cb: (row: PhotoHashRow) => void): void {
    throw new Error('Use forEachInLocationsAsync on mobile');
  }

  async forEachInLocationsAsync(
    locationIds: string[],
    cb: (row: PhotoHashRow) => void,
  ): Promise<void> {
    if (locationIds.length === 0) return;
    const placeholders = locationIds.map(() => '?').join(',');
    const result = await CapacitorSQLite.query({
      database: DB_NAME,
      statement: `SELECT photo_id, location_id, size, mtime_ms, kind, sha256, dhash
        FROM photo_hashes WHERE location_id IN (${placeholders}) ORDER BY photo_id`,
      values: locationIds,
    });
    for (const row of result.values ?? []) {
      cb(rowToPhotoHashRow(row as Record<string, unknown>));
    }
  }

  findExactDuplicateGroups(locationIds: string[]): Map<string, string[]> {
    throw new Error('Use findExactDuplicateGroupsAsync on mobile');
  }

  async findExactDuplicateGroupsAsync(locationIds: string[]): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>();
    if (locationIds.length === 0) return result;
    const placeholders = locationIds.map(() => '?').join(',');
    const rows = await CapacitorSQLite.query({
      database: DB_NAME,
      statement: `SELECT sha256, GROUP_CONCAT(photo_id) AS ids
        FROM photo_hashes
        WHERE location_id IN (${placeholders}) AND sha256 IS NOT NULL
        GROUP BY sha256 HAVING COUNT(*) > 1`,
      values: locationIds,
    });
    for (const row of rows.values ?? []) {
      const rec = row as Record<string, unknown>;
      result.set(String(rec.sha256), String(rec.ids).split(','));
    }
    return result;
  }

  forEachDhashBucket(
    bucketKey: string,
    locationIds: string[],
    cb: (row: PhotoHashRow) => void,
  ): void {
    throw new Error('Use forEachDhashBucketAsync on mobile');
  }

  async forEachDhashBucketAsync(
    bucketKey: string,
    locationIds: string[],
    cb: (row: PhotoHashRow) => void,
  ): Promise<void> {
    if (locationIds.length === 0) return;
    const bucket = parseInt(bucketKey, 16);
    const placeholders = locationIds.map(() => '?').join(',');
    const result = await CapacitorSQLite.query({
      database: DB_NAME,
      statement: `SELECT photo_id, location_id, size, mtime_ms, kind, sha256, dhash
        FROM photo_hashes
        WHERE location_id IN (${placeholders}) AND dhash IS NOT NULL AND (dhash >> 52) = ?
        ORDER BY photo_id`,
      values: [...locationIds, bucket],
    });
    for (const row of result.values ?? []) {
      cb(rowToPhotoHashRow(row as Record<string, unknown>));
    }
  }

  getIdsInDhashBuckets(bucketKeys: string[], locationIds: string[]): string[] {
    throw new Error('Use getIdsInDhashBucketsAsync on mobile');
  }

  async getIdsInDhashBucketsAsync(bucketKeys: string[], locationIds: string[]): Promise<string[]> {
    const ids = new Set<string>();
    for (const key of bucketKeys) {
      await this.forEachDhashBucketAsync(key, locationIds, (row) => ids.add(row.photoId));
    }
    return [...ids];
  }

  flush(): void {
    void this.flushAsync();
  }

  async flushAsync(): Promise<void> {
    try {
      await CapacitorSQLite.saveToStore({ database: DB_NAME });
    } catch {
      /* native may not need saveToStore */
    }
    this.writesSinceFlush = 0;
  }

  migrateFromRecords(): number {
    return 0;
  }

  private scheduleFlush(): void {
    this.writesSinceFlush++;
    if (this.writesSinceFlush >= HASH_FLUSH_INTERVAL) {
      void this.flushAsync();
    }
  }
}

let mobileHashStore: MobileHashStore | null = null;

export async function getMobileHashStore(): Promise<MobileHashStore> {
  if (!mobileHashStore) {
    mobileHashStore = new MobileHashStore();
    await mobileHashStore.init();
  }
  return mobileHashStore;
}

export function wrapMobileHashStore(store: MobileHashStore): HashStore {
  return {
    get: (id, meta) => store.getAsync(id, meta),
    loadHashMapForCandidates: (candidates) => store.loadHashMapForCandidatesAsync(candidates),
    forEachInLocations: () => {
      throw new Error('Use forEachInLocationsAsync on mobile');
    },
    forEachDhashRepresentative: (locationIds, cb) => store.forEachDhashRepresentativeAsync(locationIds, cb),
    findExactDuplicateGroups: (locationIds) => store.findExactDuplicateGroupsAsync(locationIds),
    forEachDhashBucket: () => {
      throw new Error('Use forEachDhashBucketAsync on mobile');
    },
    getIdsInDhashBuckets: (keys, locationIds) => store.getIdsInDhashBucketsAsync(keys, locationIds),
    findPhotoIdsWithDuplicateSizes: (locationIds) => store.findPhotoIdsWithDuplicateSizesAsync(locationIds),
    upsert: (id, patch, meta, options) => store.upsertAsync(id, patch, meta, options),
    upsertBatch: (entries, options) => store.upsertBatchAsync(entries, options),
    set: (id, entry) => store.setAsync(id, entry),
    syncMeta: (meta) => store.syncMeta(meta),
    remove: (id) => store.remove(id),
    rekey: (oldId, newId) => store.rekey(oldId, newId),
    removeByIds: (ids) => store.removeByIds(ids),
    clearHashesForPhoto: (id) => store.clearHashesForPhoto(id),
    flush: () => store.flushAsync(),
    migrateFromRecords: () => 0,
  };
}
