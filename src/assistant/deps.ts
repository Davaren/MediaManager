import type {
  AnalyzeOptions,
  AssistantScreenContext,
  AssistantSessionState,
  DupeScanOptions,
  FindSimilarOptions,
  ManagedLocation,
  OrganizeOptions,
  OrganizePlan,
  PersonWithStats,
  PhotoAnalysisDetail,
  PhotoMetadata,
  PhotosQueryOptions,
  PhotosQueryResult,
} from '../shared/types';

export interface LibraryAssistantDeps {
  queryPhotosCount(options: PhotosQueryOptions): number;
  queryPhotos(options: PhotosQueryOptions): PhotosQueryResult;
  listPeople(): PersonWithStats[];
  getLocations(): ManagedLocation[];
  findSimilar(
    photoId: string,
    options?: FindSimilarOptions,
  ): Promise<{ anchorId: string; matches: { id: string; distance: number }[] }>;
  getPhotoAnalysis(photoId: string): PhotoAnalysisDetail | null;
  getPhotoMetadata(photoId: string): PhotoMetadata | null;
  getPhotoFilePath?(photoId: string): string | null;
  planOrganize(options: OrganizeOptions): OrganizePlan;
  applyOrganize(plan: OrganizePlan): Promise<unknown>;
  scanDupes(options: DupeScanOptions): Promise<unknown>;
  startAnalysis(options: AnalyzeOptions): Promise<unknown>;
  getPersonAvatarPath?(personId: string): string | null;
}

export type MobileAssistantContext = {
  context?: AssistantScreenContext;
  session?: AssistantSessionState;
};
