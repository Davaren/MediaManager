import type { FaceRecord } from '../../../../src/shared/types';
import type { ReviewFacesLoadOptions } from '../../ai/reviewFacesLoad';

export type PersonStats = {
  faceCount: number;
  photoCount: number;
  firstFaceId?: string;
};

export interface FacesStatsRepository {
  getPersonStatsMap(locationIds: string[]): Map<string, PersonStats>;
  getIndexedFaceSampleIds(
    personId: string,
    locationIds: string[],
    preferredId?: string,
    limit?: number,
  ): string[];
  countReviewEligible(locationIds: string[], options: ReviewFacesLoadOptions): number;
  loadReviewEligibleFaces(locationIds: string[], options: ReviewFacesLoadOptions): FaceRecord[];
  loadAssignedFaces(locationIds: string[], embeddingVersion?: number): FaceRecord[];
}
