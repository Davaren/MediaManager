import type { TagReviewGroup } from '../../../src/shared/types';
import { getLibraryDb } from './libraryDb';

export type TagReviewQueryScope = {
  locationIds: string[];
};

export type TagReviewStats = {
  tagReviewCount: number;
  pendingTags: number;
};

function locationClause(locationIds: string[]): { sql: string; params: string[] } {
  const placeholders = locationIds.map(() => '?').join(', ');
  return { sql: `p.location_id IN (${placeholders})`, params: locationIds };
}

function parsePhotoIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw.split(',').filter(Boolean);
}

/** SQL-backed tag review groups — excludes tags already accepted as user tags. */
export function getTagReviewGroupsFromLibrary(
  scope: TagReviewQueryScope,
  minSceneTagConfidence: number,
): TagReviewGroup[] {
  const { locationIds } = scope;
  if (locationIds.length === 0) return [];

  const loc = locationClause(locationIds);
  const byTag = new Map<string, { photoIds: Set<string>; scores: number[] }>();

  const sceneRows = getLibraryDb()
    .prepare(
      `SELECT sts.tag, GROUP_CONCAT(DISTINCT sts.photo_id) AS photo_ids,
              AVG(sts.score) AS avg_confidence
       FROM scene_tag_scores sts
       INNER JOIN photo_analysis pa ON pa.photo_id = sts.photo_id AND pa.status = 'done'
       INNER JOIN photos p ON p.id = sts.photo_id AND ${loc.sql}
       LEFT JOIN photo_tags ut ON ut.photo_id = sts.photo_id
         AND ut.tag = sts.tag COLLATE NOCASE AND ut.kind = 'user'
       WHERE sts.score >= ? AND ut.photo_id IS NULL
       GROUP BY sts.tag`,
    )
    .all(...loc.params, minSceneTagConfidence) as Array<{
    tag: string;
    photo_ids: string;
    avg_confidence: number;
  }>;

  for (const row of sceneRows) {
    const photoIds = parsePhotoIds(row.photo_ids);
    byTag.set(String(row.tag), {
      photoIds: new Set(photoIds),
      scores: photoIds.map(() => Number(row.avg_confidence)),
    });
  }

  const llmRows = getLibraryDb()
    .prepare(
      `SELECT pt.tag, GROUP_CONCAT(DISTINCT pt.photo_id) AS photo_ids
       FROM photo_tags pt
       INNER JOIN photo_analysis pa ON pa.photo_id = pt.photo_id AND pa.status = 'done'
       INNER JOIN photos p ON p.id = pt.photo_id AND ${loc.sql}
       LEFT JOIN photo_tags ut ON ut.photo_id = pt.photo_id
         AND ut.tag = pt.tag COLLATE NOCASE AND ut.kind = 'user'
       WHERE pt.kind = 'llm' AND ut.photo_id IS NULL
       GROUP BY pt.tag`,
    )
    .all(...loc.params) as Array<{ tag: string; photo_ids: string }>;

  for (const row of llmRows) {
    const tag = String(row.tag);
    const group = byTag.get(tag) ?? { photoIds: new Set<string>(), scores: [] };
    for (const photoId of parsePhotoIds(row.photo_ids)) {
      group.photoIds.add(photoId);
    }
    byTag.set(tag, group);
  }

  const nsfwRow = getLibraryDb()
    .prepare(
      `SELECT GROUP_CONCAT(DISTINCT pa.photo_id) AS photo_ids
       FROM photo_analysis pa
       INNER JOIN photos p ON p.id = pa.photo_id AND ${loc.sql}
       LEFT JOIN photo_tags ut ON ut.photo_id = pa.photo_id
         AND ut.tag = 'nsfw' COLLATE NOCASE AND ut.kind = 'user'
       WHERE pa.status = 'done' AND pa.is_nsfw = 1 AND pa.nsfw_dismissed = 0 AND ut.photo_id IS NULL`,
    )
    .get(...loc.params) as { photo_ids?: string | null };

  const nsfwIds = parsePhotoIds(nsfwRow?.photo_ids ?? undefined);
  if (nsfwIds.length > 0) {
    byTag.set('nsfw', { photoIds: new Set(nsfwIds), scores: [] });
  }

  return [...byTag.entries()]
    .map(([tag, { photoIds, scores }]) => {
      const ids = [...photoIds];
      return {
        tag,
        photoIds: ids,
        photoCount: ids.length,
        avgConfidence:
          scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : undefined,
      };
    })
    .sort((a, b) => b.photoCount - a.photoCount);
}

/** Aggregate tag review counts without building full group payloads. */
export function getTagReviewStatsFromLibrary(
  scope: TagReviewQueryScope,
  minSceneTagConfidence: number,
): TagReviewStats {
  const { locationIds } = scope;
  if (locationIds.length === 0) {
    return { tagReviewCount: 0, pendingTags: 0 };
  }

  const loc = locationClause(locationIds);
  const tagCounts = new Map<string, number>();

  const sceneRows = getLibraryDb()
    .prepare(
      `SELECT sts.tag, COUNT(DISTINCT sts.photo_id) AS photo_count
       FROM scene_tag_scores sts
       INNER JOIN photo_analysis pa ON pa.photo_id = sts.photo_id AND pa.status = 'done'
       INNER JOIN photos p ON p.id = sts.photo_id AND ${loc.sql}
       LEFT JOIN photo_tags ut ON ut.photo_id = sts.photo_id
         AND ut.tag = sts.tag COLLATE NOCASE AND ut.kind = 'user'
       WHERE sts.score >= ? AND ut.photo_id IS NULL
       GROUP BY sts.tag`,
    )
    .all(...loc.params, minSceneTagConfidence) as Array<{ tag: string; photo_count: number }>;

  for (const row of sceneRows) {
    tagCounts.set(String(row.tag), Number(row.photo_count));
  }

  const llmRows = getLibraryDb()
    .prepare(
      `SELECT pt.tag, COUNT(DISTINCT pt.photo_id) AS photo_count
       FROM photo_tags pt
       INNER JOIN photo_analysis pa ON pa.photo_id = pt.photo_id AND pa.status = 'done'
       INNER JOIN photos p ON p.id = pt.photo_id AND ${loc.sql}
       LEFT JOIN photo_tags ut ON ut.photo_id = pt.photo_id
         AND ut.tag = pt.tag COLLATE NOCASE AND ut.kind = 'user'
       WHERE pt.kind = 'llm' AND ut.photo_id IS NULL
       GROUP BY pt.tag`,
    )
    .all(...loc.params) as Array<{ tag: string; photo_count: number }>;

  for (const row of llmRows) {
    const tag = String(row.tag);
    const existing = tagCounts.get(tag) ?? 0;
    tagCounts.set(tag, Math.max(existing, Number(row.photo_count)));
  }

  const nsfwRow = getLibraryDb()
    .prepare(
      `SELECT COUNT(DISTINCT pa.photo_id) AS photo_count
       FROM photo_analysis pa
       INNER JOIN photos p ON p.id = pa.photo_id AND ${loc.sql}
       LEFT JOIN photo_tags ut ON ut.photo_id = pa.photo_id
         AND ut.tag = 'nsfw' COLLATE NOCASE AND ut.kind = 'user'
       WHERE pa.status = 'done' AND pa.is_nsfw = 1 AND pa.nsfw_dismissed = 0 AND ut.photo_id IS NULL`,
    )
    .get(...loc.params) as { photo_count?: number };

  const nsfwCount = Number(nsfwRow?.photo_count ?? 0);
  if (nsfwCount > 0) {
    tagCounts.set('nsfw', nsfwCount);
  }

  let pendingTags = 0;
  for (const count of tagCounts.values()) pendingTags += count;
  return {
    tagReviewCount: tagCounts.size,
    pendingTags,
  };
}
