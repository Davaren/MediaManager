/** Unified library.db schema — canonical tables + FTS5 search index. */
export const LIBRARY_TABLES_SQL = `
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
  is_live_photo           INTEGER NOT NULL DEFAULT 0,
  live_photo_role         TEXT,
  live_photo_companion_id TEXT,
  live_photo_content_id   TEXT,
  effective_date_taken_ms INTEGER NOT NULL DEFAULT 0,
  date_provenance         TEXT NOT NULL DEFAULT 'mtime',
  assigned_people_count   INTEGER NOT NULL DEFAULT 0,
  rating                  INTEGER CHECK (rating IS NULL OR (rating BETWEEN 1 AND 5)),
  gps_latitude            REAL,
  gps_longitude           REAL,
  gps_provenance          TEXT,
  place_id                TEXT
);

CREATE TABLE IF NOT EXISTS geo_places (
  id            TEXT PRIMARY KEY,
  cache_key     TEXT NOT NULL UNIQUE,
  latitude      REAL NOT NULL,
  longitude     REAL NOT NULL,
  country       TEXT,
  admin_area    TEXT,
  locality      TEXT,
  display_name  TEXT,
  geocoded_at   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS photo_backup_refs (
  photo_id          TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
  file_id           TEXT NOT NULL,
  relative_path     TEXT NOT NULL,
  domain            TEXT NOT NULL,
  source            TEXT,
  message_context   TEXT,
  file_blob         BLOB,
  protection_class  INTEGER,
  wrapped_key_b64   TEXT
);

CREATE TABLE IF NOT EXISTS photo_metadata (
  photo_id         TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
  caption          TEXT,
  notes            TEXT,
  rating           INTEGER CHECK (rating IS NULL OR (rating BETWEEN 1 AND 5)),
  date_override_ms INTEGER,
  updated_at       INTEGER NOT NULL DEFAULT 0,
  caption_source   TEXT,
  rating_source    TEXT,
  notes_source     TEXT
);

CREATE TABLE IF NOT EXISTS sync_changelog (
  revision   INTEGER NOT NULL,
  type       TEXT NOT NULL,
  photo_id   TEXT NOT NULL,
  PRIMARY KEY (revision, photo_id)
);

CREATE TABLE IF NOT EXISTS photo_tags (
  photo_id  TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  tag       TEXT NOT NULL COLLATE NOCASE,
  kind      TEXT NOT NULL CHECK (kind IN ('user', 'scene', 'llm', 'exif', 'iptc', 'video_meta')),
  PRIMARY KEY (photo_id, tag, kind)
);

CREATE TABLE IF NOT EXISTS scene_tag_scores (
  photo_id  TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  tag       TEXT NOT NULL COLLATE NOCASE,
  score     REAL NOT NULL,
  PRIMARY KEY (photo_id, tag)
);

CREATE TABLE IF NOT EXISTS photo_analysis (
  photo_id        TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
  status          TEXT NOT NULL,
  analyzed_at     INTEGER,
  source_mtime_ms INTEGER,
  ollama_caption  TEXT,
  error           TEXT,
  is_nsfw         INTEGER NOT NULL DEFAULT 0,
  nsfw_score      REAL,
  nsfw_method     TEXT,
  nsfw_dismissed  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS faces (
  id                TEXT PRIMARY KEY,
  photo_id          TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  person_id         TEXT,
  box_x             REAL NOT NULL,
  box_y             REAL NOT NULL,
  box_w             REAL NOT NULL,
  box_h             REAL NOT NULL,
  embedding         BLOB,
  confidence        REAL NOT NULL,
  embedding_version INTEGER,
  review_skipped    INTEGER NOT NULL DEFAULT 0,
  external_face_id  TEXT,
  external_provider TEXT
);

CREATE TABLE IF NOT EXISTS people (
  id                     TEXT PRIMARY KEY,
  name                   TEXT NOT NULL,
  created_at             INTEGER NOT NULL,
  is_placeholder         INTEGER NOT NULL DEFAULT 0,
  representative_face_id TEXT,
  external_person_id     TEXT,
  external_provider      TEXT,
  avatar_crop_x          REAL,
  avatar_crop_y          REAL,
  avatar_crop_w          REAL,
  avatar_crop_h          REAL
);

CREATE TABLE IF NOT EXISTS photo_hashes (
  photo_id  TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
  sha256    TEXT,
  dhash     INTEGER
);
`;

export const LIBRARY_INDEXES_SQL = `
CREATE INDEX IF NOT EXISTS idx_photos_location ON photos(location_id);
CREATE INDEX IF NOT EXISTS idx_photos_date ON photos(effective_date_taken_ms);
CREATE INDEX IF NOT EXISTS idx_photos_name ON photos(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_photos_gps ON photos(gps_latitude, gps_longitude)
  WHERE gps_latitude IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_photos_place ON photos(place_id) WHERE place_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_photos_location_date ON photos(location_id, effective_date_taken_ms DESC);
CREATE INDEX IF NOT EXISTS idx_photos_location_kind ON photos(location_id, kind);
CREATE INDEX IF NOT EXISTS idx_photos_assigned_count ON photos(assigned_people_count) WHERE assigned_people_count > 0;
CREATE INDEX IF NOT EXISTS idx_photos_rating ON photos(rating) WHERE rating IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_geo_places_country ON geo_places(country COLLATE NOCASE)
  WHERE country IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_geo_places_locality ON geo_places(locality COLLATE NOCASE)
  WHERE locality IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_changelog_since ON sync_changelog(revision);
CREATE INDEX IF NOT EXISTS idx_photo_metadata_updated ON photo_metadata(updated_at);
CREATE INDEX IF NOT EXISTS idx_photo_tags_tag ON photo_tags(tag);
CREATE INDEX IF NOT EXISTS idx_photo_tags_kind ON photo_tags(kind);
CREATE INDEX IF NOT EXISTS idx_photo_tags_tag_photo ON photo_tags(tag, photo_id);
CREATE INDEX IF NOT EXISTS idx_scene_tag_scores_score ON scene_tag_scores(score);
CREATE INDEX IF NOT EXISTS idx_analysis_nsfw ON photo_analysis(photo_id) WHERE is_nsfw = 1;
CREATE INDEX IF NOT EXISTS idx_analysis_status ON photo_analysis(status) WHERE status = 'done';
CREATE INDEX IF NOT EXISTS idx_faces_photo ON faces(photo_id);
CREATE INDEX IF NOT EXISTS idx_faces_person ON faces(person_id) WHERE person_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_faces_photo_person ON faces(photo_id, person_id) WHERE person_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_faces_unassigned ON faces(review_skipped, person_id)
  WHERE person_id IS NULL AND review_skipped = 0;
CREATE INDEX IF NOT EXISTS idx_faces_unassigned_version ON faces(review_skipped, person_id, embedding_version)
  WHERE person_id IS NULL AND review_skipped = 0;
CREATE INDEX IF NOT EXISTS idx_hashes_sha256 ON photo_hashes(sha256) WHERE sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hashes_dhash_bucket ON photo_hashes((dhash >> 52)) WHERE dhash IS NOT NULL;
`;

export const LIBRARY_SCHEMA_SQL = LIBRARY_TABLES_SQL + LIBRARY_INDEXES_SQL;

export const LIBRARY_FTS_SCHEMA_SQL = `
CREATE VIRTUAL TABLE IF NOT EXISTS photo_search USING fts5(
  photo_id UNINDEXED,
  content,
  tokenize='trigram'
);
`;
