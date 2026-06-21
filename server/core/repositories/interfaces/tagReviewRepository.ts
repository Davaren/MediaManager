import type { TagReviewGroup } from '../../../../src/shared/types';
import type { TagReviewStats } from '../../library/tagReviewQuery';

export type TagReviewScope = {
  locationIds: string[];
};

export interface TagReviewRepository {
  getStats(scope: TagReviewScope, minSceneTagConfidence: number): TagReviewStats;
  getGroups(scope: TagReviewScope, minSceneTagConfidence: number): TagReviewGroup[];
}
