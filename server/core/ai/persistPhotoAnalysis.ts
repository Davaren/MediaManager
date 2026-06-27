import type { PhotoRecord, SceneTagScore } from '../../../src/shared/types';
import type { AiSettings } from '../../../src/shared/types';
import { detectFaces, type DetectedFace } from './faceAnalysis';
// sceneClassification pulls @huggingface/transformers; load it lazily so it
// stays off the startup path (this module is reachable from boot via imageStraighten).
import { getAnalysisStore, buildSuggestedTags } from './analysisStore';
import { getFacesStore } from './facesStore';
import { getFaceCropFromDecoded } from './faceCrop';
import { sanitizeFaceDetections } from './faceBox';
import { rebuildAiSummaryForPhoto } from './aiSummaryCompute';
import { normalizeAiSettings } from './aiSettingsMigration';
import type { FaceProviderContext } from './faceProvider';
import type { DecodedImage } from './imageDecode';
import { resolveEffectivePhotoPath } from '../edits';

export interface PersistPhotoAnalysisInput {
  photo: PhotoRecord;
  diskPath: string;
  decoded: DecodedImage;
  detected: DetectedFace[];
  sceneTags?: SceneTagScore[];
  settings: AiSettings;
  providerCtx?: FaceProviderContext;
  preservePriorAssignments?: boolean;
  existingCaption?: string;
  extraSuggestedTags?: string[];
  classifyScene?: boolean;
}

export async function persistPhotoAnalysis(input: PersistPhotoAnalysisInput): Promise<void> {
  const {
    photo,
    decoded,
    detected,
    settings,
    preservePriorAssignments = true,
    existingCaption,
    extraSuggestedTags = [],
    classifyScene = true,
  } = input;

  const analysisStore = getAnalysisStore();
  const facesStore = getFacesStore();
  const ai = normalizeAiSettings(settings);

  const priorFaceIds = facesStore.getByPhoto(photo.id).map((f) => f.id);
  const deduped = sanitizeFaceDetections(detected);
  const faceRecords = facesStore.replaceForPhoto(
    photo.id,
    deduped.map((d) => ({
      box: d.box,
      embedding: d.embedding,
      confidence: d.confidence,
      embeddingVersion: d.embeddingVersion,
      ...(d.externalFaceId ? { externalFaceId: d.externalFaceId } : {}),
      ...(d.externalProvider ? { externalProvider: d.externalProvider } : {}),
      ...(d.personId ? { personId: d.personId } : {}),
    })),
    { preservePriorAssignments, skipSummaryRebuild: true },
  );

  await Promise.all(
    faceRecords.map((face) => getFaceCropFromDecoded(face.id, decoded, face.box, photo.id, photo.locationId)),
  );

  const { syncFaceClustersAfterPhotoUpdate } = await import('./faceClusterHooks');
  syncFaceClustersAfterPhotoUpdate(photo.id, priorFaceIds, faceRecords, settings);

  let sceneTags = input.sceneTags ?? [];
  if (!input.sceneTags && classifyScene) {
    const { classifySceneFromDecoded } = await import('./sceneClassification');
    sceneTags = await classifySceneFromDecoded(decoded, ai.minSceneTagConfidence);
  }
  const suggestedFromScene = buildSuggestedTags(sceneTags, ai.minSceneTagConfidence);
  const suggestedTags = [...new Set([...suggestedFromScene, ...extraSuggestedTags])];

  analysisStore.upsert(
    {
      photoId: photo.id,
      sceneTags,
      suggestedTags,
      faceIds: faceRecords.map((f) => f.id),
      analyzedAt: Date.now(),
      sourceMtimeMs: photo.mtimeMs,
      status: 'done',
      ...(existingCaption ? { ollamaCaption: existingCaption } : {}),
    },
    { skipSummaryRebuild: true },
  );
  rebuildAiSummaryForPhoto(photo.id);
}

export async function persistPhotoAnalysisFromPath(
  photo: PhotoRecord,
  diskPath: string,
  decoded: DecodedImage,
  settings: AiSettings,
  providerCtx?: FaceProviderContext,
  options: Omit<PersistPhotoAnalysisInput, 'photo' | 'diskPath' | 'decoded' | 'detected' | 'settings' | 'providerCtx'> = {},
): Promise<void> {
  const sourcePath = resolveEffectivePhotoPath(photo.id, diskPath);
  const ai = normalizeAiSettings(settings);
  const detected = await detectFaces(sourcePath, photo.id, ai, providerCtx, decoded);
  await persistPhotoAnalysis({
    photo,
    diskPath,
    decoded,
    detected,
    settings,
    providerCtx,
    ...options,
  });
}
