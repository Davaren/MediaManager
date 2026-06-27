import type {
  AnalyzeOptions,
  AssistantVoiceSessionRequest,
  DupeScanOptions,
  FindSimilarOptions,
  OrganizeOptions,
  OrganizePlan,
  PhotosQueryOptions,
} from '../../../src/shared/types';
import * as fs from 'fs';
import { personAvatarPath } from '../ai/personAvatar';

export interface AssistantHost {
  queryPhotosCount: (options: PhotosQueryOptions) => number;
  queryPhotos: (options: PhotosQueryOptions) => import('../../../src/shared/types').PhotosQueryResult;
  listPeople: () => import('../../../src/shared/types').PersonWithStats[];
  getLocations: () => import('../../../src/shared/types').ManagedLocation[];
  findSimilar: (
    photoId: string,
    options?: FindSimilarOptions,
  ) => Promise<{ anchorId: string; matches: { id: string; distance: number }[] }>;
  getPhotoAnalysis: (photoId: string) => import('../../../src/shared/types').PhotoAnalysisDetail | null;
  getPhotoMetadata: (photoId: string) => import('../../../src/shared/types').PhotoMetadata | null;
  getPhotoFilePath: (photoId: string) => string | null;
  planOrganize: (options: OrganizeOptions) => OrganizePlan;
  applyOrganize: (plan: OrganizePlan) => Promise<unknown>;
  scanDupes: (options: DupeScanOptions) => Promise<unknown>;
  startAnalysis: (options: AnalyzeOptions) => Promise<unknown>;
}

export function buildAssistantDeps(host: AssistantHost) {
  return {
    queryPhotosCount: (options: PhotosQueryOptions) => host.queryPhotosCount(options),
    queryPhotos: (options: PhotosQueryOptions) => host.queryPhotos(options),
    listPeople: () => host.listPeople(),
    getLocations: () => host.getLocations(),
    findSimilar: (photoId: string, options?: FindSimilarOptions) =>
      host.findSimilar(photoId, options),
    getPhotoAnalysis: (photoId: string) => host.getPhotoAnalysis(photoId),
    getPhotoMetadata: (photoId: string) => host.getPhotoMetadata(photoId),
    getPhotoFilePath: (photoId: string) => host.getPhotoFilePath(photoId),
    getPersonAvatarPath: (personId: string) => {
      const p = personAvatarPath(personId);
      try {
        return fs.existsSync(p) ? p : null;
      } catch {
        return null;
      }
    },
    planOrganize: (options: OrganizeOptions) => host.planOrganize(options),
    applyOrganize: (plan: OrganizePlan) => host.applyOrganize(plan),
    scanDupes: (options: DupeScanOptions) => host.scanDupes(options),
    startAnalysis: (options: AnalyzeOptions) => host.startAnalysis(options),
  };
}

export function buildAssistantVoiceSessionRequest(
  request: AssistantVoiceSessionRequest = {},
): AssistantVoiceSessionRequest {
  return request;
}
