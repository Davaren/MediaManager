import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { configurePaths } from '../paths';
import { initWritableSqliteBackend } from '../sqlite/writableDb';
import { openWritableDatabase } from '../sqlite/writableDb';
import { getLibraryDb, libraryDbPath, resetLibraryDbForTests, scheduleLibraryFlush } from './libraryDb';

/** Pre-geo photos table shape — matches databases created before gps columns existed. */
const LEGACY_PHOTOS_TABLE_SQL = `
CREATE TABLE catalog_meta (
  key   TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

CREATE TABLE photos (
  id                      TEXT PRIMARY KEY,
  location_id             TEXT NOT NULL,
  path                    TEXT NOT NULL DEFAULT '',
  name                    TEXT NOT NULL DEFAULT '',
  ext                     TEXT NOT NULL DEFAULT '',
  kind                    TEXT NOT NULL DEFAULT 'photo',
  size                    INTEGER NOT NULL DEFAULT 0,
  mtime_ms                INTEGER NOT NULL DEFAULT 0,
  birthtime_ms            INTEGER,
  width                   INTEGER,
  height                  INTEGER,
  duration_ms             INTEGER,
  is_live_photo           INTEGER NOT NULL DEFAULT 0,
  live_photo_role         TEXT,
  live_photo_companion_id TEXT,
  live_photo_content_id   TEXT,
  effective_date_taken_ms INTEGER NOT NULL DEFAULT 0,
  date_provenance         TEXT NOT NULL DEFAULT 'mtime'
);
`;

describe('getLibraryDb migration', () => {
  let tmpDir: string;

  beforeEach(async () => {
    await initWritableSqliteBackend();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-library-db-'));
    configurePaths({ userDataDir: tmpDir });
    resetLibraryDbForTests();
  });

  afterEach(() => {
    resetLibraryDbForTests();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  it('migrates legacy databases missing gps columns', () => {
    const legacyDb = openWritableDatabase(libraryDbPath());
    legacyDb.exec(LEGACY_PHOTOS_TABLE_SQL);
    legacyDb.close();

    const db = getLibraryDb();
    const cols = db
      .prepare('PRAGMA table_info(photos)')
      .all() as Array<{ name: string }>;
    const names = new Set(cols.map((c) => c.name));

    assert.ok(names.has('gps_latitude'));
    assert.ok(names.has('gps_longitude'));
    assert.ok(names.has('gps_provenance'));
    assert.ok(names.has('place_id'));

    assert.ok(names.has('capture_taken_ms'));
    assert.ok(names.has('capture_source'));
    assert.ok(names.has('capture_confidence'));

    db.prepare('INSERT INTO photos (id, location_id, gps_latitude, gps_longitude) VALUES (?, ?, ?, ?)').run(
      'p1',
      'loc1',
      37.77,
      -122.42,
    );
    const row = db.prepare('SELECT gps_latitude, gps_longitude FROM photos WHERE id = ?').get('p1') as {
      gps_latitude: number;
      gps_longitude: number;
    };
    assert.equal(row.gps_latitude, 37.77);
    assert.equal(row.gps_longitude, -122.42);
  });

  it('defers WAL checkpoint while a transaction is open', async () => {
    const db = getLibraryDb();
    db.prepare(
      `INSERT INTO photos (id, location_id, capture_taken_ms, capture_source)
       VALUES ('seed', 'loc1', NULL, 'unknown')`,
    ).run();

    await new Promise<void>((resolve, reject) => {
      try {
        db.transaction(() => {
          for (let i = 0; i < 30; i++) scheduleLibraryFlush();
        });
      } catch (err) {
        reject(err);
        return;
      }
      setImmediate(resolve);
    });
  });
});
