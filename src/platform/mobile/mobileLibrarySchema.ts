/** Mobile library.db schema — catalog + metadata (SQLite via Capacitor). */
export const MOBILE_LIBRARY_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS catalog_meta (
  key   TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS photos (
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
  asset_uri               TEXT NOT NULL DEFAULT '',
  asset_id                TEXT NOT NULL DEFAULT '',
  capture_taken_ms        INTEGER,
  capture_source          TEXT NOT NULL DEFAULT 'unknown',
  capture_confidence      TEXT NOT NULL DEFAULT 'none',
  rating                  INTEGER
);

CREATE TABLE IF NOT EXISTS photo_metadata (
  photo_id         TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
  caption          TEXT,
  notes            TEXT,
  rating           INTEGER,
  date_override_ms INTEGER,
  updated_at       INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS photo_tags (
  photo_id  TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  tag       TEXT NOT NULL COLLATE NOCASE,
  kind      TEXT NOT NULL DEFAULT 'user',
  PRIMARY KEY (photo_id, tag, kind)
);

CREATE INDEX IF NOT EXISTS idx_photos_location ON photos(location_id);
CREATE INDEX IF NOT EXISTS idx_photos_location_date ON photos(location_id, capture_taken_ms DESC);
CREATE INDEX IF NOT EXISTS idx_photo_tags_tag ON photo_tags(tag);
`;

export const MOBILE_LIBRARY_DB_NAME = 'mm_library';
