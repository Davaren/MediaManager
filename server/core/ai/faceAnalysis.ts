import type { AiSettings, FaceBox, FaceRecord, MediaKind } from '../../../src/shared/types';
import type { DownloadProgressCallback } from './auraFaceDownload';
import type { FacePipelineOptions, FaceProviderContext } from './faceProvider';
import type { DecodedImage } from './imageDecode';
import {
  detectFacesForTier,
  embedExistingFacesForTier,
  embedFaceRegionForTier,
  ensureFaceModelsForTier,
} from './faceProvider';

export interface DetectedFace {
  box: FaceBox;
  embedding: number[];
  confidence: number;
  embeddingVersion: number;
  externalFaceId?: string;
  externalProvider?: import('../../../src/shared/types').CloudFaceProvider;
  personId?: string;
}

export async function ensureFaceModels(
  onProgress?: DownloadProgressCallback,
  ai?: AiSettings,
  ctx?: FaceProviderContext,
  options?: FacePipelineOptions,
): Promise<void> {
  if (!ai) {
    const { ensureAuraFaceModels } = await import('./auraFaceBackend');
    return ensureAuraFaceModels(onProgress, options);
  }
  return ensureFaceModelsForTier(ai, onProgress, ctx, options);
}

export async function detectFaces(
  filePath: string,
  photoId: string,
  ai?: AiSettings,
  ctx?: FaceProviderContext,
  decoded?: DecodedImage | null,
  options?: FacePipelineOptions,
): Promise<DetectedFace[]> {
  if (!ai) {
    const { auraFaceDetectAndEmbed, auraFaceDetectOnly, ensureAuraFaceModels } = await import('./auraFaceBackend');
    const { decodeImageForAnalysis } = await import('./imageDecode');
    const { AURAFACE_EMBEDDING_VERSION, DETECTION_ONLY_EMBEDDING_VERSION } = await import(
      '../../../src/shared/types'
    );
    const embed = options?.embed !== false;
    await ensureAuraFaceModels(undefined, { embed });
    const image = decoded ?? (await decodeImageForAnalysis(filePath, photoId));
    if (!image) return [];
    if (!embed) {
      const detections = await auraFaceDetectOnly(image);
      return detections.map((det) => ({
        box: det.box,
        embedding: [],
        confidence: det.confidence,
        embeddingVersion: DETECTION_ONLY_EMBEDDING_VERSION,
      }));
    }
    const detections = await auraFaceDetectAndEmbed(image);
    return detections.map((det) => ({
      box: det.box,
      embedding: det.embedding,
      confidence: det.confidence,
      embeddingVersion: AURAFACE_EMBEDDING_VERSION,
    }));
  }
  return detectFacesForTier(filePath, photoId, ai, ctx, decoded, options);
}

export async function embedExistingFaces(
  filePath: string,
  photoId: string,
  existingFaces: FaceRecord[],
  ai: AiSettings,
  mediaKind: MediaKind = 'photo',
): Promise<DetectedFace[]> {
  return embedExistingFacesForTier(filePath, photoId, existingFaces, ai, mediaKind);
}

export async function embedFaceRegion(
  filePath: string,
  photoId: string,
  box: FaceBox,
  ai?: AiSettings,
  mediaKind: MediaKind = 'photo',
): Promise<{ embedding: number[]; confidence: number; embeddingVersion: number }> {
  if (!ai) {
    const { auraFaceEmbedRegion, ensureAuraFaceModels } = await import('./auraFaceBackend');
    const { decodeImageForAnalysis } = await import('./imageDecode');
    const { decodeVideoPosterFrame } = await import('./videoFrameDecode');
    const { AURAFACE_EMBEDDING_VERSION } = await import('../../../src/shared/types');
    await ensureAuraFaceModels();
    const decoded =
      mediaKind === 'video'
        ? await decodeVideoPosterFrame(filePath)
        : await decodeImageForAnalysis(filePath, photoId);
    if (!decoded) throw new Error('Cannot decode image for face tagging.');
    const result = await auraFaceEmbedRegion(decoded, box);
    return { ...result, embeddingVersion: AURAFACE_EMBEDDING_VERSION };
  }
  return embedFaceRegionForTier(filePath, photoId, box, ai, mediaKind);
}

export async function resetFaceModels(): Promise<void> {
  const { resetAuraFaceModels } = await import('./auraFaceBackend');
  resetAuraFaceModels();
}

export { AURAFACE_EMBEDDING_VERSION as CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
