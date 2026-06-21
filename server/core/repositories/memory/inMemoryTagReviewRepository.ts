import type { TagReviewGroup } from '../../../../src/shared/types';
import type { TagReviewRepository, TagReviewScope } from '../interfaces/tagReviewRepository';
import type { TagReviewStats } from '../../library/tagReviewQuery';

/** Stub in-memory tag review — mobile returns empty stats until analysis is wired. */
export class InMemoryTagReviewRepository implements TagReviewRepository {
  constructor(
    private getGroupsFn?: (
      scope: TagReviewScope,
      minSceneTagConfidence: number,
    ) => TagReviewGroup[],
  ) {}

  getStats(scope: TagReviewScope, minSceneTagConfidence: number): TagReviewStats {
    const groups = this.getGroups(scope, minSceneTagConfidence);
    return {
      tagReviewCount: groups.length,
      pendingTags: groups.reduce((sum, g) => sum + g.photoCount, 0),
    };
  }

  getGroups(scope: TagReviewScope, minSceneTagConfidence: number): TagReviewGroup[] {
    if (this.getGroupsFn) return this.getGroupsFn(scope, minSceneTagConfidence);
    void scope;
    void minSceneTagConfidence;
    return [];
  }
}
