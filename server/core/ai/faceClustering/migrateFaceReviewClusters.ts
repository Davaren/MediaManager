import { readJson } from '../../../../src/shared/jsonStore';
import {
  DEFAULT_AI_SETTINGS,
  type Settings,
} from '../../../../src/shared/types';
import { userDataFile } from '../../paths';
import type { WritableDb } from '../../sqlite/writableDb';
import { normalizeAiSettings, getExpectedEmbeddingVersion } from '../aiSettingsMigration';
import { getClusterThresholdFromSettings } from '../personMatching';
import { rebuildLocationClusters } from './faceClusterService';

/** One-shot schema migration: add cluster tables/column and backfill persisted clusters. */
export function migrateFaceReviewClustersSchema(database: WritableDb): void {
  const faceCols = database
    .prepare('PRAGMA table_info(faces)')
    .all() as Array<{ name: string }>;

  const clusterTable = database
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='face_review_clusters'",
    )
    .get() as { name: string } | undefined;

  if (!clusterTable) {
    database.exec(`
      CREATE TABLE IF NOT EXISTS face_review_clusters (
        id                     TEXT PRIMARY KEY,
        location_id            TEXT NOT NULL,
        representative_face_id TEXT NOT NULL,
        face_count             INTEGER NOT NULL,
        photo_count            INTEGER NOT NULL,
        cohesion               REAL,
        build_threshold        REAL NOT NULL,
        embedding_version      INTEGER NOT NULL,
        updated_at             INTEGER NOT NULL
      );
    `);
  }

  if (faceCols.some((c) => c.name === 'review_cluster_id')) return;

  database.exec('ALTER TABLE faces ADD COLUMN review_cluster_id TEXT');
  try {
    database.exec(`
      CREATE INDEX IF NOT EXISTS idx_faces_review_cluster ON faces(review_cluster_id)
        WHERE review_cluster_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_face_review_clusters_location ON face_review_clusters(location_id);
    `);
  } catch {
    /* indexes may exist */
  }

  console.log('[PhotoManager] Backfilling persisted face review clusters…');
  const settings = readJson<Settings>(userDataFile('settings.json'), {
    locations: [],
    ai: DEFAULT_AI_SETTINGS,
  } as unknown as Settings);
  const ai = normalizeAiSettings({ ...DEFAULT_AI_SETTINGS, ...settings.ai });
  const embeddingVersion = getExpectedEmbeddingVersion(ai);
  const clusterThreshold = getClusterThresholdFromSettings(ai);
  const locationRows = database
    .prepare('SELECT DISTINCT location_id FROM photos')
    .all() as Array<{ location_id: string }>;
  const locationIds = locationRows.map((row) => String(row.location_id));

  let total = 0;
  for (const locationId of locationIds) {
    total += rebuildLocationClusters(locationId, { embeddingVersion, clusterThreshold });
  }
  database.checkpoint();
  console.log(`[PhotoManager] Face review cluster backfill complete (${total} faces).`);
}
