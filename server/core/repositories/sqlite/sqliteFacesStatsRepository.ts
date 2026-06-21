import {
  countReviewEligibleFacesForScope,
  getFacesStore,
  loadAssignedFacesForScope,
  loadReviewEligibleFacesForScope,
} from '../../ai/facesStore';
import type { ReviewFacesLoadOptions } from '../../ai/reviewFacesLoad';
import type { FacesStatsRepository, PersonStats } from '../interfaces/facesStatsRepository';

export class SqliteFacesStatsRepository implements FacesStatsRepository {
  getPersonStatsMap(locationIds: string[]): Map<string, PersonStats> {
    return getFacesStore().getPersonStatsMapForLocations(locationIds);
  }

  getIndexedFaceSampleIds(
    personId: string,
    locationIds: string[],
    preferredId?: string,
    limit = 6,
  ): string[] {
    return getFacesStore().getIndexedFaceSampleIds(personId, locationIds, preferredId, limit);
  }

  countReviewEligible(locationIds: string[], options: ReviewFacesLoadOptions): number {
    return countReviewEligibleFacesForScope(locationIds, options);
  }

  loadReviewEligibleFaces(locationIds: string[], options: ReviewFacesLoadOptions) {
    return loadReviewEligibleFacesForScope(locationIds, options);
  }

  loadAssignedFaces(locationIds: string[], embeddingVersion?: number) {
    return loadAssignedFacesForScope(locationIds, embeddingVersion);
  }
}
