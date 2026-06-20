import { userDataFile } from '../paths';
import { openWritableDatabase, type WritableDb } from '../sqlite/writableDb';
import { LIBRARY_FTS_SCHEMA_SQL, LIBRARY_INDEXES_SQL, LIBRARY_TABLES_SQL } from './schema';

const FLUSH_INTERVAL = 25;

let db: WritableDb | null = null;
let writesSinceFlush = 0;

export function libraryDbPath(): string {
  return userDataFile('library.db');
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
}

export function getLibraryDb(): WritableDb {
  if (!db) {
    db = openWritableDatabase(libraryDbPath());
    db.exec(LIBRARY_TABLES_SQL);
    migrateLibrarySchema(db);
    db.exec(LIBRARY_INDEXES_SQL);
    try {
      db.exec(LIBRARY_FTS_SCHEMA_SQL);
    } catch {
      /* FTS5 trigram may be unavailable on older SQLite builds */
    }
  }
  return db;
}

export function scheduleLibraryFlush(): void {
  writesSinceFlush++;
  if (writesSinceFlush >= FLUSH_INTERVAL) {
    flushLibraryDb();
  }
}

export function flushLibraryDb(): void {
  if (!db) return;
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

export function isLibraryMigrationComplete(): boolean {
  return getCatalogMeta('json_migrated', 0) === 1;
}

export function markLibraryMigrationComplete(): void {
  setCatalogMeta('json_migrated', 1);
}
