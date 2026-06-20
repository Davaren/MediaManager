import type { TagReviewGroup } from '../../../src/shared/types';
import { getLibraryDb } from './libraryDb';

export type TagReviewQueryScope = {
  locationIds: string[];
};

/** SQL-backed tag review groups — excludes tags already accepted as user tags. */
export function getTagReviewGroupsFromLibrary(
  scope: TagReviewQueryScope,
  minSceneTagConfidence: number,
): TagReviewGroup[] {
  const { locationIds } = scope;
  if (locationIds.length === 0) return [];

  const locationPlaceholders = locationIds.map(() => '?').join(', ');
  const byTag = new Map<string, { photoIds: string[]; scores: number[] }>();

  const sceneRows = getLibraryDb()
    .prepare(
      `SELECT sts.tag, sts.photo_id, sts.score
       FROM scene_tag_scores sts
       INNER JOIN photo_analysis pa ON pa.photo_id = sts.photo_id AND pa.status = 'done'
       INNER JOIN photos p ON p.id = sts.photo_id AND p.location_id IN (${locationPlaceholders})
       LEFT JOIN photo_tags ut ON ut.photo_id = sts.photo_id
         AND ut.tag = sts.tag COLLATE NOCASE AND ut.kind = 'user'
       WHERE sts.score >= ? AND ut.photo_id IS NULL`,
    )
    .all(...locationIds, minSceneTagConfidence) as Array<{
    tag: string;
    photo_id: string;
    score: number;
  }>;

  for (const row of sceneRows) {
    addTagCandidate(byTag, String(row.tag), String(row.photo_id), Number(row.score));
  }

  const llmRows = getLibraryDb()
    .prepare(
      `SELECT pt.tag, pt.photo_id
       FROM photo_tags pt
       INNER JOIN photo_analysis pa ON pa.photo_id = pt.photo_id AND pa.status = 'done'
       INNER JOIN photos p ON p.id = pt.photo_id AND p.location_id IN (${locationPlaceholders})
       LEFT JOIN photo_tags ut ON ut.photo_id = pt.photo_id
         AND ut.tag = pt.tag COLLATE NOCASE AND ut.kind = 'user'
       WHERE pt.kind = 'llm' AND ut.photo_id IS NULL`,
    )
    .all(...locationIds) as Array<{ tag: string; photo_id: string }>;

  for (const row of llmRows) {
    const photoId = String(row.photo_id);
    const tag = String(row.tag);
    if (byTag.get(tag)?.photoIds.includes(photoId)) continue;
    addTagCandidate(byTag, tag, photoId);
  }

  const nsfwRows = getLibraryDb()
    .prepare(
      `SELECT pa.photo_id
       FROM photo_analysis pa
       INNER JOIN photos p ON p.id = pa.photo_id AND p.location_id IN (${locationPlaceholders})
       LEFT JOIN photo_tags ut ON ut.photo_id = pa.photo_id
         AND ut.tag = 'nsfw' COLLATE NOCASE AND ut.kind = 'user'
       WHERE pa.status = 'done' AND pa.is_nsfw = 1 AND pa.nsfw_dismissed = 0 AND ut.photo_id IS NULL`,
    )
    .all(...locationIds) as Array<{ photo_id: string }>;

  for (const row of nsfwRows) {
    addTagCandidate(byTag, 'nsfw', String(row.photo_id));
  }

  return [...byTag.entries()]
    .map(([tag, { photoIds, scores }]) => ({
      tag,
      photoIds,
      photoCount: photoIds.length,
      avgConfidence:
        scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : undefined,
    }))
    .sort((a, b) => b.photoCount - a.photoCount);
}

function addTagCandidate(
  byTag: Map<string, { photoIds: string[]; scores: number[] }>,
  tag: string,
  photoId: string,
  score?: number,
): void {
  const group = byTag.get(tag) ?? { photoIds: [], scores: [] };
  group.photoIds.push(photoId);
  if (score !== undefined) group.scores.push(score);
  byTag.set(tag, group);
}
