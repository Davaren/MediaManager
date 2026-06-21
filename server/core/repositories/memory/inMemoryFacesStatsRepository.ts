import type { FaceRecord } from '../../../../src/shared/types';
import type { ReviewFacesLoadOptions } from '../../ai/reviewFacesLoad';
import { isReviewClusterCandidate } from '../../ai/reviewFacesLoad';
import type { FacesStatsRepository, PersonStats } from '../interfaces/facesStatsRepository';

/** In-memory faces stats stub for mobile/tests. */
export class InMemoryFacesStatsRepository implements FacesStatsRepository {
  constructor(
    private statsMap: Map<string, PersonStats> = new Map(),
    private reviewFaces: FaceRecord[] = [],
    private assigned: FaceRecord[] = [],
  ) {}

  getPersonStatsMap(_locationIds: string[]): Map<string, PersonStats> {
    return new Map(this.statsMap);
  }

  getIndexedFaceSampleIds(
    personId: string,
    _locationIds: string[],
    preferredId?: string,
    limit = 6,
  ): string[] {
    const stats = this.statsMap.get(personId);
    const ids: string[] = [];
    if (preferredId) ids.push(preferredId);
    else if (stats?.firstFaceId) ids.push(stats.firstFaceId);
    return ids.slice(0, limit);
  }

  countReviewEligible(_locationIds: string[], _options: ReviewFacesLoadOptions): number {
    return this.reviewFaces.length;
  }

  loadReviewEligibleFaces(_locationIds: string[], options: ReviewFacesLoadOptions): FaceRecord[] {
    const candidates = this.reviewFaces.filter((f) => isReviewClusterCandidate(f, options));
    const singletons = this.reviewFaces
      .filter((f) => !isReviewClusterCandidate(f, options))
      .map((f) => ({ ...f, embedding: [] }));
    return [...candidates, ...singletons];
  }

  loadAssignedFaces(_locationIds: string[], _embeddingVersion?: number): FaceRecord[] {
    return [...this.assigned];
  }
}
