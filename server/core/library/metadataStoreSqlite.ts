import type { PhotoMetadata, PhotoMetadataUpdate, PhotoRecord } from '../../../src/shared/types';
import {
  defaultDateTakenMs,
  inferDateTakenFromPath,
  shouldCorrectStoredDateTaken,
  shouldPopulateDateTaken,
} from '../../../src/shared/photoDate';
import { getLibraryDb, scheduleLibraryFlush, flushLibraryDb } from './libraryDb';
import { ensurePhotoRow } from './ensurePhotoRow';
import type { PhotoIndexSqlite } from './photoIndexSqlite';

const BATCH_SIZE = 400;

function normalizeTags(tags: string[] | undefined): string[] | undefined {
  if (!tags) return undefined;
  const cleaned = [...new Set(tags.map((t) => t.trim()).filter(Boolean))];
  return cleaned.length > 0 ? cleaned : undefined;
}

function normalizeMetadata(meta: PhotoMetadata): PhotoMetadata | null {
  const caption = meta.caption?.trim();
  const notes = meta.notes?.trim();
  const tags = normalizeTags(meta.tags);
  const rating =
    meta.rating !== undefined && meta.rating >= 1 && meta.rating <= 5
      ? Math.round(meta.rating)
      : undefined;
  const dateTakenMs =
    meta.dateTakenMs !== undefined && Number.isFinite(meta.dateTakenMs) && meta.dateTakenMs > 0
      ? Math.round(meta.dateTakenMs)
      : undefined;
  const gpsLatitude =
    meta.gpsLatitude !== undefined && Number.isFinite(meta.gpsLatitude)
      ? meta.gpsLatitude
      : undefined;
  const gpsLongitude =
    meta.gpsLongitude !== undefined && Number.isFinite(meta.gpsLongitude)
      ? meta.gpsLongitude
      : undefined;

  const normalized: PhotoMetadata = {};
  if (caption) normalized.caption = caption;
  if (tags) normalized.tags = tags;
  if (rating) normalized.rating = rating;
  if (notes) normalized.notes = notes;
  if (dateTakenMs) normalized.dateTakenMs = dateTakenMs;
  if (gpsLatitude !== undefined) normalized.gpsLatitude = gpsLatitude;
  if (gpsLongitude !== undefined) normalized.gpsLongitude = gpsLongitude;
  if (meta.gpsCleared) normalized.gpsCleared = true;
  if (meta.updatedAt) normalized.updatedAt = meta.updatedAt;

  return Object.keys(normalized).length > 0 ? normalized : null;
}

function rowToMetadata(row: {
  caption?: string | null;
  notes?: string | null;
  rating?: number | null;
  date_override_ms?: number | null;
  updated_at?: number;
}): PhotoMetadata | null {
  const meta: PhotoMetadata = {};
  if (row.caption) meta.caption = row.caption;
  if (row.notes) meta.notes = row.notes;
  if (row.rating != null && row.rating >= 1) meta.rating = row.rating;
  if (row.date_override_ms != null && row.date_override_ms > 0) meta.dateTakenMs = row.date_override_ms;
  if (row.updated_at) meta.updatedAt = row.updated_at;
  return normalizeMetadata(meta);
}

export class MetadataStoreSqlite {
  private flushTimer: NodeJS.Timeout | null = null;
  private _photoIndex: PhotoIndexSqlite | null = null;

  bindPhotoIndex(index: PhotoIndexSqlite): void {
    this._photoIndex = index;
  }

  get(photoId: string): PhotoMetadata | null {
    const row = getLibraryDb()
      .prepare(
        `SELECT caption, notes, rating, date_override_ms, updated_at FROM photo_metadata WHERE photo_id = ?`,
      )
      .get(photoId) as Record<string, unknown> | undefined;
    if (!row) {
      const tags = this.loadUserTags(photoId);
      if (tags.length === 0) return null;
      return { tags };
    }
    const meta = rowToMetadata(row as Parameters<typeof rowToMetadata>[0]) ?? {};
    const tags = this.loadUserTags(photoId);
    if (tags.length > 0) meta.tags = tags;
    return Object.keys(meta).length > 0 ? meta : null;
  }

  getForSummary(photoId: string): PhotoMetadata | undefined {
    return this.get(photoId) ?? undefined;
  }

  getBatch(photoIds: string[]): Map<string, PhotoMetadata> {
    const result = new Map<string, PhotoMetadata>();
    if (photoIds.length === 0) return result;
    for (let i = 0; i < photoIds.length; i += BATCH_SIZE) {
      const chunk = photoIds.slice(i, i + BATCH_SIZE);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = getLibraryDb()
        .prepare(
          `SELECT photo_id, caption, notes, rating, date_override_ms, updated_at
           FROM photo_metadata WHERE photo_id IN (${placeholders})`,
        )
        .all(...chunk) as Array<Record<string, unknown>>;
      const tagsByPhoto = this.loadUserTagsBatch(chunk);
      for (const row of rows) {
        const id = String(row.photo_id);
        const meta = rowToMetadata(row as Parameters<typeof rowToMetadata>[0]) ?? {};
        const tags = tagsByPhoto.get(id);
        if (tags?.length) meta.tags = tags;
        if (Object.keys(meta).length > 0) result.set(id, meta);
      }
      for (const id of chunk) {
        if (result.has(id)) continue;
        const tags = tagsByPhoto.get(id);
        if (tags?.length) result.set(id, { tags });
      }
    }
    return result;
  }

  private loadUserTags(photoId: string): string[] {
    const rows = getLibraryDb()
      .prepare(`SELECT tag FROM photo_tags WHERE photo_id = ? AND kind = 'user' ORDER BY tag`)
      .all(photoId) as Array<{ tag: string }>;
    return rows.map((r) => String(r.tag));
  }

  private loadUserTagsBatch(photoIds: string[]): Map<string, string[]> {
    const result = new Map<string, string[]>();
    if (photoIds.length === 0) return result;
    for (let i = 0; i < photoIds.length; i += BATCH_SIZE) {
      const chunk = photoIds.slice(i, i + BATCH_SIZE);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = getLibraryDb()
        .prepare(
          `SELECT photo_id, tag FROM photo_tags
           WHERE photo_id IN (${placeholders}) AND kind = 'user'
           ORDER BY photo_id, tag`,
        )
        .all(...chunk) as Array<{ photo_id: string; tag: string }>;
      for (const row of rows) {
        const id = String(row.photo_id);
        const tags = result.get(id);
        if (tags) tags.push(String(row.tag));
        else result.set(id, [String(row.tag)]);
      }
    }
    return result;
  }

  *iterBackfillCandidates(
    filter: 'missing-date' | 'all',
    batchSize: number,
  ): Iterable<Array<{ photo: PhotoRecord; metadata: PhotoMetadata | null }>> {
    if (!this._photoIndex) return;
    const BATCH = Math.max(1, batchSize);
    for (const batch of this._photoIndex.iterPhotoRecords(BATCH)) {
      if (filter === 'missing-date') {
        const metaBatch = this.getBatch(batch.map((p) => p.id));
        yield batch.map((photo) => ({
          photo,
          metadata: metaBatch.get(photo.id) ?? null,
        }));
      } else {
        yield batch.map((photo) => ({
          photo,
          metadata: this.get(photo.id),
        }));
      }
    }
  }

  /** Ensure photos row exists before FK-backed metadata writes. */
  private ensureParentPhotoRow(photoId: string, metadata: PhotoMetadata | null): boolean {
    const exists = getLibraryDb()
      .prepare('SELECT 1 AS x FROM photos WHERE id = ?')
      .get(photoId);
    if (exists) return true;
    const record = this._photoIndex?.get(photoId);
    if (!record) return false;
    ensurePhotoRow(photoId, record.locationId, record, metadata);
    return true;
  }

  ensureDefaultDateTaken(
    photoId: string,
    photo: Pick<PhotoRecord, 'mtimeMs' | 'birthtimeMs'>,
  ): void {
    if (!shouldPopulateDateTaken(this.get(photoId))) return;
    this.update(photoId, { dateTakenMs: defaultDateTakenMs(photo) });
  }

  applyScanDateTaken(
    photoId: string,
    dateTakenMs: number,
    options: { authoritative?: boolean } = {},
  ): void {
    if (!Number.isFinite(dateTakenMs) || dateTakenMs <= 0) return;
    if (options.authoritative || shouldPopulateDateTaken(this.get(photoId))) {
      this.update(photoId, { dateTakenMs: Math.round(dateTakenMs) });
    }
  }

  backfillMissingDateTaken(photos: PhotoRecord[]): number {
    let updated = 0;
    for (const photo of photos) {
      if (!shouldPopulateDateTaken(this.get(photo.id))) continue;
      this.update(photo.id, { dateTakenMs: defaultDateTakenMs(photo) });
      updated++;
    }
    if (updated > 0) this.flush();
    return updated;
  }

  backfillIncorrectDateTaken(
    photos: PhotoRecord[],
    locationPathById: ReadonlyMap<string, string>,
  ): number {
    let updated = 0;
    for (const photo of photos) {
      const locationPath = locationPathById.get(photo.locationId);
      const pathDate = locationPath
        ? inferDateTakenFromPath(photo.path, locationPath, photo.mtimeMs)
        : undefined;
      if (pathDate !== undefined) {
        const stored = this.get(photo.id)?.dateTakenMs;
        if (stored !== pathDate) {
          this.update(photo.id, { dateTakenMs: pathDate });
          updated++;
        }
        continue;
      }
      const stored = this.get(photo.id);
      if (!shouldCorrectStoredDateTaken(stored?.dateTakenMs, photo)) continue;
      this.update(photo.id, { dateTakenMs: defaultDateTakenMs(photo) });
      updated++;
    }
    if (updated > 0) this.flush();
    return updated;
  }

  update(photoId: string, patch: PhotoMetadataUpdate): PhotoMetadata {
    const existing = this.get(photoId) ?? {};
    const merged: PhotoMetadata = { ...existing, updatedAt: Date.now() };

    if (patch.caption !== undefined) merged.caption = patch.caption;
    if (patch.notes !== undefined) merged.notes = patch.notes;
    if (patch.tags !== undefined) merged.tags = normalizeTags(patch.tags) ?? [];
    if (patch.rating !== undefined) {
      if (patch.rating === null || patch.rating === 0) delete merged.rating;
      else merged.rating = patch.rating;
    }
    if (patch.dateTakenMs !== undefined) {
      if (patch.dateTakenMs === null) delete merged.dateTakenMs;
      else merged.dateTakenMs = patch.dateTakenMs;
    }
    if (patch.gpsLatitude !== undefined) {
      if (patch.gpsLatitude === null) delete merged.gpsLatitude;
      else merged.gpsLatitude = patch.gpsLatitude;
    }
    if (patch.gpsLongitude !== undefined) {
      if (patch.gpsLongitude === null) delete merged.gpsLongitude;
      else merged.gpsLongitude = patch.gpsLongitude;
    }
    if (patch.gpsCleared !== undefined) {
      if (patch.gpsCleared) merged.gpsCleared = true;
      else delete merged.gpsCleared;
    }

    const normalized = normalizeMetadata(merged);
    if (normalized && !this.ensureParentPhotoRow(photoId, normalized)) {
      return normalized;
    }
    getLibraryDb().transaction(() => {
      if (!normalized) {
        getLibraryDb().prepare('DELETE FROM photo_metadata WHERE photo_id = ?').run(photoId);
        getLibraryDb()
          .prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND kind = 'user'`)
          .run(photoId);
      } else {
        getLibraryDb()
          .prepare(
            `INSERT INTO photo_metadata (photo_id, caption, notes, rating, date_override_ms, updated_at,
              caption_source, rating_source, notes_source)
             VALUES (?, ?, ?, ?, ?, ?, 'user', 'user', 'user')
             ON CONFLICT(photo_id) DO UPDATE SET
               caption = excluded.caption,
               notes = excluded.notes,
               rating = excluded.rating,
               date_override_ms = excluded.date_override_ms,
               updated_at = excluded.updated_at,
               caption_source = 'user',
               rating_source = 'user',
               notes_source = 'user'`,
          )
          .run(
            photoId,
            normalized.caption ?? null,
            normalized.notes ?? null,
            normalized.rating ?? null,
            normalized.dateTakenMs ?? null,
            normalized.updatedAt ?? Date.now(),
          );

        getLibraryDb()
          .prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND kind = 'user'`)
          .run(photoId);
        for (const tag of normalized.tags ?? []) {
          getLibraryDb()
            .prepare(`INSERT OR IGNORE INTO photo_tags (photo_id, tag, kind) VALUES (?, ?, 'user')`)
            .run(photoId, tag.toLowerCase());
        }
      }

      const record = this._photoIndex?.get(photoId);
      if (record) {
        const { syncPhotoCatalogRow } = require('./queryIndex') as typeof import('./queryIndex');
        syncPhotoCatalogRow(record, this);
      }
    });

    this.scheduleFlush();
    return normalized ?? {};
  }

  delete(photoId: string): void {
    getLibraryDb().transaction(() => {
      getLibraryDb().prepare('DELETE FROM photo_metadata WHERE photo_id = ?').run(photoId);
      getLibraryDb()
        .prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND kind = 'user'`)
        .run(photoId);
    });
    this.scheduleFlush();
  }

  rekey(oldId: string, newId: string): void {
    getLibraryDb().transaction(() => {
      getLibraryDb()
        .prepare('UPDATE photo_metadata SET photo_id = ? WHERE photo_id = ?')
        .run(newId, oldId);
      getLibraryDb()
        .prepare('UPDATE photo_tags SET photo_id = ? WHERE photo_id = ?')
        .run(newId, oldId);
    });
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => this.flush(), 500);
  }

  flush(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    flushLibraryDb();
  }
}
