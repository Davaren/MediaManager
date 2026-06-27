import type { AiSettings, FaceRecord } from '../../../src/shared/types';
import { normalizeAiSettings, getExpectedEmbeddingVersion } from './aiSettingsMigration';
import { getClusterThresholdFromSettings } from './personMatching';
import { onPhotoFacesUpdated } from './faceClustering/faceClusterService';

export function syncFaceClustersAfterPhotoUpdate(
  photoId: string,
  priorFaceIds: readonly string[],
  faceRecords: FaceRecord[],
  settings: AiSettings,
): void {
  const ai = normalizeAiSettings(settings);
  if (ai.faceTier === 'cloud') return;

  const currentIds = new Set(faceRecords.map((f) => f.id));
  const removedFaceIds = priorFaceIds.filter((id) => !currentIds.has(id));

  onPhotoFacesUpdated(photoId, faceRecords, removedFaceIds, {
    embeddingVersion: getExpectedEmbeddingVersion(ai),
    clusterThreshold: getClusterThresholdFromSettings(ai),
  });
}
