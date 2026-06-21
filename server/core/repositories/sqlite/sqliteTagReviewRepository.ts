import type { TagReviewGroup } from '../../../../src/shared/types';
import {
  getTagReviewGroupsFromLibrary,
  getTagReviewStatsFromLibrary,
} from '../../library/tagReviewQuery';
import type { TagReviewRepository, TagReviewScope } from '../interfaces/tagReviewRepository';

export class SqliteTagReviewRepository implements TagReviewRepository {
  getStats(scope: TagReviewScope, minSceneTagConfidence: number) {
    return getTagReviewStatsFromLibrary(scope, minSceneTagConfidence);
  }

  getGroups(scope: TagReviewScope, minSceneTagConfidence: number): TagReviewGroup[] {
    return getTagReviewGroupsFromLibrary(scope, minSceneTagConfidence);
  }
}
