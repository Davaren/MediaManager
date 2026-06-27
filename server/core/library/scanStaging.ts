import * as crypto from 'crypto';
import type { PhotoIndex } from '../store';
import { getLibraryDb } from './libraryDb';
import {
  flushScannedPhotosToLibrary,
  type PendingCatalogSync,
} from './backupCatalogSync';

export const SCAN_SEEN_STAGING_BATCH = 500;
export const SCAN_CATALOG_STAGING_BATCH = 200;
const CATALOG_FLUSH_BATCH = 150;

export type ScanCatalogStagingOptions = PendingCatalogSync['options'];

/** Spills seen IDs and deferred catalog rows to SQLite during a location walk. */
export class ScanStagingSession {
  private readonly sessionId: string;
  private seenBuffer: string[] = [];
  private catalogBuffer: Array<{ photoId: string; options: ScanCatalogStagingOptions }> = [];
  private discarded = false;

  constructor(readonly locationId: string) {
    this.sessionId = `${locationId}:${Date.now()}:${crypto.randomBytes(4).toString('hex')}`;
    discardStaleStagingForLocation(locationId);
  }

  addSeen(photoId: string): void {
    if (this.discarded) return;
    this.seenBuffer.push(photoId);
    if (this.seenBuffer.length >= SCAN_SEEN_STAGING_BATCH) {
      this.flushSeenBuffer();
    }
  }

  queueCatalog(photoId: string, options: ScanCatalogStagingOptions): void {
    if (this.discarded) return;
    this.catalogBuffer.push({ photoId, options });
    if (this.catalogBuffer.length >= SCAN_CATALOG_STAGING_BATCH) {
      this.flushCatalogBuffer();
    }
  }

  flushSeenBuffer(): void {
    if (this.seenBuffer.length === 0 || this.discarded) return;
    const db = getLibraryDb();
    const insert = db.prepare(
      'INSERT OR IGNORE INTO scan_seen_staging (session_id, photo_id) VALUES (?, ?)',
    );
    const batch = this.seenBuffer;
    this.seenBuffer = [];
    db.transaction(() => {
      for (const photoId of batch) {
        insert.run(this.sessionId, photoId);
      }
    });
  }

  flushCatalogBuffer(): void {
    if (this.catalogBuffer.length === 0 || this.discarded) return;
    const db = getLibraryDb();
    const insert = db.prepare(
      'INSERT OR REPLACE INTO scan_catalog_staging (session_id, photo_id, options_json) VALUES (?, ?, ?)',
    );
    const batch = this.catalogBuffer;
    this.catalogBuffer = [];
    db.transaction(() => {
      for (const item of batch) {
        insert.run(this.sessionId, item.photoId, JSON.stringify(item.options));
      }
    });
  }

  /** Drop staged rows without tombstoning or catalog sync (cancelled scan). */
  discard(): void {
    if (this.discarded) return;
    this.discarded = true;
    this.seenBuffer = [];
    this.catalogBuffer = [];
    const db = getLibraryDb();
    db.prepare('DELETE FROM scan_seen_staging WHERE session_id = ?').run(this.sessionId);
    db.prepare('DELETE FROM scan_catalog_staging WHERE session_id = ?').run(this.sessionId);
  }

  /** Flush buffers, remove vanished files, run deferred catalog sync, clean staging tables. */
  async finish(
    index: PhotoIndex,
    onCatalogProgress?: (stepDone: number, stepTotal: number) => void,
  ): Promise<void> {
    if (this.discarded) return;
    this.flushSeenBuffer();
    this.flushCatalogBuffer();

    const unseen = getLibraryDb()
      .prepare(
        `SELECT p.id FROM photos p
         WHERE p.location_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM scan_seen_staging s
           WHERE s.session_id = ? AND s.photo_id = p.id
         )`,
      )
      .all(this.locationId, this.sessionId) as Array<{ id: string }>;
    for (const row of unseen) {
      index.remove(row.id);
    }

    await flushStagedCatalogToLibrary(this.sessionId, index, onCatalogProgress);
    this.cleanupStagingTables();
  }

  private cleanupStagingTables(): void {
    const db = getLibraryDb();
    db.prepare('DELETE FROM scan_seen_staging WHERE session_id = ?').run(this.sessionId);
    db.prepare('DELETE FROM scan_catalog_staging WHERE session_id = ?').run(this.sessionId);
  }
}

export function discardStaleStagingForLocation(locationId: string): void {
  const pattern = `${locationId}:%`;
  const db = getLibraryDb();
  db.prepare('DELETE FROM scan_seen_staging WHERE session_id LIKE ?').run(pattern);
  db.prepare('DELETE FROM scan_catalog_staging WHERE session_id LIKE ?').run(pattern);
}

export async function flushStagedCatalogToLibrary(
  sessionId: string,
  index: PhotoIndex,
  onProgress?: (stepDone: number, stepTotal: number) => void,
): Promise<void> {
  const total = (
    getLibraryDb()
      .prepare('SELECT COUNT(*) AS c FROM scan_catalog_staging WHERE session_id = ?')
      .get(sessionId) as { c: number }
  ).c;
  onProgress?.(0, total);

  const select = getLibraryDb().prepare(
    'SELECT photo_id, options_json FROM scan_catalog_staging WHERE session_id = ? LIMIT ?',
  );
  const deleteRow = getLibraryDb().prepare(
    'DELETE FROM scan_catalog_staging WHERE session_id = ? AND photo_id = ?',
  );

  let synced = 0;
  for (;;) {
    const rows = select.all(sessionId, CATALOG_FLUSH_BATCH) as Array<{
      photo_id: string;
      options_json: string;
    }>;
    if (rows.length === 0) break;

    const pending: PendingCatalogSync[] = [];
    for (const row of rows) {
      const record = index.get(row.photo_id);
      if (!record) {
        deleteRow.run(sessionId, row.photo_id);
        continue;
      }
      let options: ScanCatalogStagingOptions = {};
      try {
        options = JSON.parse(row.options_json) as ScanCatalogStagingOptions;
      } catch {
        /* treat as empty hints */
      }
      pending.push({ record, options });
    }

    if (pending.length > 0) {
      await flushScannedPhotosToLibrary(pending);
      synced += pending.length;
      onProgress?.(synced, total);
    }

    for (const row of rows) {
      deleteRow.run(sessionId, row.photo_id);
    }
  }
}
