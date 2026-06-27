import { userDataFile } from '../paths';
import { openWritableDatabase, type WritableDb } from '../sqlite/writableDb';
import { LIBRARY_FTS_SCHEMA_SQL, LIBRARY_INDEXES_SQL, LIBRARY_TABLES_SQL } from './schema';
import { bootMark, bootTimedSync } from '../../../src/shared/bootLog';
import { migrateFaceReviewClustersSchema } from '../ai/faceClustering/migrateFaceReviewClusters';

const FLUSH_INTERVAL = 25;

let db: WritableDb | null = null;
let writesSinceFlush = 0;
let flushScheduled = false;

export function libraryDbPath(): string {
  return userDataFile('library.db');
}

function integrityCheckOk(database: WritableDb): boolean {
  try {
    const rows = database.prepare('PRAGMA integrity_check').all() as Array<
      Record<string, unknown> | string
    >;
    const first = rows[0];
    const value =
      typeof first === 'string'
        ? first
        : typeof first?.integrity_check === 'string'
          ? first.integrity_check
          : '';
    return value === 'ok';
  } catch {
    return false;
  }
}

function repairLibraryDbIndexesIfNeeded(database: WritableDb): void {
  if (integrityCheckOk(database)) return;
  bootMark('library:reindex-start');
  console.warn(
    '[PhotoManager] library.db integrity check failed — REINDEX started (this may take a few minutes)…',
  );
  try {
    database.exec('REINDEX');
    const ok = integrityCheckOk(database);
    database.checkpoint();
    if (ok) {
      console.log('[PhotoManager] REINDEX finished — library.db integrity ok');
      bootMark('library:reindex-done', { ok: true });
    } else {
      console.error('[PhotoManager] library.db still corrupt after REINDEX');
      bootMark('library:reindex-done', { ok: false });
    }
  } catch (err) {
    console.error('[PhotoManager] library.db REINDEX failed:', err);
    bootMark('library:reindex-failed');
  }
}

let maintenanceScheduled = false;

/** Runs integrity check + REINDEX off the critical startup path. */
export function scheduleLibraryDbMaintenance(): void {
  if (maintenanceScheduled || !db) return;
  maintenanceScheduled = true;
  setImmediate(() => {
    if (!db) return;
    repairLibraryDbIndexesIfNeeded(db);
  });
}

function migrateLibrarySchema(database: WritableDb): void {
  const cols = database
    .prepare('PRAGMA table_info(photo_analysis)')
    .all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'nsfw_dismissed')) {
    database.exec(
      'ALTER TABLE photo_analysis ADD COLUMN nsfw_dismissed INTEGER NOT NULL DEFAULT 0',
    );
  }

  const photoCols = database
    .prepare('PRAGMA table_info(photos)')
    .all() as Array<{ name: string }>;
  if (!photoCols.some((c) => c.name === 'assigned_people_count')) {
    database.exec(
      'ALTER TABLE photos ADD COLUMN assigned_people_count INTEGER NOT NULL DEFAULT 0',
    );
  }
  if (!photoCols.some((c) => c.name === 'rating')) {
    database.exec(
      'ALTER TABLE photos ADD COLUMN rating INTEGER CHECK (rating IS NULL OR (rating BETWEEN 1 AND 5))',
    );
  }
  if (!photoCols.some((c) => c.name === 'gps_latitude')) {
    database.exec(`
      ALTER TABLE photos ADD COLUMN gps_latitude REAL;
      ALTER TABLE photos ADD COLUMN gps_longitude REAL;
      ALTER TABLE photos ADD COLUMN gps_provenance TEXT;
      ALTER TABLE photos ADD COLUMN place_id TEXT;
    `);
  }

  const peopleCols = database
    .prepare('PRAGMA table_info(people)')
    .all() as Array<{ name: string }>;
  if (!peopleCols.some((c) => c.name === 'avatar_crop_x')) {
    database.exec(`
      ALTER TABLE people ADD COLUMN avatar_crop_x REAL;
      ALTER TABLE people ADD COLUMN avatar_crop_y REAL;
      ALTER TABLE people ADD COLUMN avatar_crop_w REAL;
      ALTER TABLE people ADD COLUMN avatar_crop_h REAL;
    `);
  }

  const changelogCols = database
    .prepare('PRAGMA table_info(sync_changelog)')
    .all() as Array<{ name: string }>;
  if (changelogCols.length > 0 && !changelogCols.some((c) => c.name === 'change_hints')) {
    database.exec('ALTER TABLE sync_changelog ADD COLUMN change_hints TEXT');
  }

  if (!photoCols.some((c) => c.name === 'capture_taken_ms')) {
    database.exec(`
      ALTER TABLE photos ADD COLUMN capture_taken_ms INTEGER;
      ALTER TABLE photos ADD COLUMN capture_source TEXT NOT NULL DEFAULT 'unknown';
      ALTER TABLE photos ADD COLUMN capture_confidence TEXT NOT NULL DEFAULT 'none';
    `);
    database
      .prepare(
        `INSERT INTO catalog_meta (key, value) VALUES ('capture_date_reextract_v1', 0)
         ON CONFLICT(key) DO UPDATE SET value = 0`,
      )
      .run();
    try {
      database.exec(`
        CREATE INDEX IF NOT EXISTS idx_photos_capture_date ON photos(capture_taken_ms);
        CREATE INDEX IF NOT EXISTS idx_photos_location_capture_date ON photos(location_id, capture_taken_ms DESC);
      `);
    } catch {
      /* index may exist */
    }
  }

  migrateFaceReviewClustersSchema(database);
}

export function getLibraryDb(): WritableDb {
  if (!db) {
    console.log('[PhotoManager] Opening library.db…');
    bootTimedSync('library:open-db', () => {
      db = openWritableDatabase(libraryDbPath());
    });
    bootTimedSync('library:schema-migrate', () => {
      db!.exec(LIBRARY_TABLES_SQL);
      migrateLibrarySchema(db!);
    });
    bootTimedSync('library:indexes', () => db!.exec(LIBRARY_INDEXES_SQL));
    bootTimedSync('library:fts', () => {
      try {
        db!.exec(LIBRARY_FTS_SCHEMA_SQL);
      } catch {
        /* FTS5 trigram may be unavailable on older SQLite builds */
      }
    });
  }
  return db!;
}

export function scheduleLibraryFlush(): void {
  writesSinceFlush++;
  if (writesSinceFlush < FLUSH_INTERVAL || flushScheduled) return;
  flushScheduled = true;
  setImmediate(() => {
    flushScheduled = false;
    flushLibraryDb();
  });
}

export function flushLibraryDb(): void {
  if (!db) return;
  flushScheduled = false;
  db.checkpoint();
  writesSinceFlush = 0;
}

export function closeLibraryDb(): void {
  if (!db) return;
  db.close();
  db = null;
  writesSinceFlush = 0;
}

export function resetLibraryDbForTests(): void {
  closeLibraryDb();
  maintenanceScheduled = false;
  flushScheduled = false;
  writesSinceFlush = 0;
}

export function getCatalogMeta(key: string, fallback = 0): number {
  const row = getLibraryDb()
    .prepare('SELECT value FROM catalog_meta WHERE key = ?')
    .get(key);
  return row ? Number(row.value) : fallback;
}

export function setCatalogMeta(key: string, value: number): void {
  getLibraryDb()
    .prepare('INSERT INTO catalog_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value);
  scheduleLibraryFlush();
}
