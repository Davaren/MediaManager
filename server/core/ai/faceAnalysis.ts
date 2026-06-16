import type { AiSettings, FaceBox } from '../../../src/shared/types';
import type { DownloadProgressCallback } from './auraFaceDownload';
import type { FaceProviderContext } from './faceProvider';
import type { DecodedImage } from './imageDecode';
import {
  detectFacesForTier,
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
): Promise<void> {
  if (!ai) {
    const { ensureAuraFaceModels } = await import('./auraFaceBackend');
    return ensureAuraFaceModels(onProgress);
  }
  return ensureFaceModelsForTier(ai, onProgress, ctx);
}

export async function detectFaces(
  filePath: string,
  photoId: string,
  ai?: AiSettings,
  ctx?: FaceProviderContext,
  decoded?: DecodedImage | null,
): Promise<DetectedFace[]> {
  if (!ai) {
    const { auraFaceDetectAndEmbed, ensureAuraFaceModels } = await import('./auraFaceBackend');
    const { decodeImageForAnalysis } = await import('./imageDecode');
    const { AURAFACE_EMBEDDING_VERSION } = await import('../../../src/shared/types');
    await ensureAuraFaceModels();
    const image = decoded ?? (await decodeImageForAnalysis(filePath, photoId));
    if (!image) return [];
    const detections = await auraFaceDetectAndEmbed(image);
    return detections.map((det) => ({
      box: det.box,
      embedding: det.embedding,
      confidence: det.confidence,
      embeddingVersion: AURAFACE_EMBEDDING_VERSION,
    }));
  }
  return detectFacesForTier(filePath, photoId, ai, ctx, decoded);
}

export async function embedFaceRegion(
  filePath: string,
  photoId: string,
  box: FaceBox,
  ai?: AiSettings,
): Promise<{ embedding: number[]; confidence: number; embeddingVersion: number }> {
  if (!ai) {
    const { auraFaceEmbedRegion, ensureAuraFaceModels } = await import('./auraFaceBackend');
    const { decodeImageForAnalysis } = await import('./imageDecode');
    const { AURAFACE_EMBEDDING_VERSION } = await import('../../../src/shared/types');
    await ensureAuraFaceModels();
    const decoded = await decodeImageForAnalysis(filePath, photoId);
    if (!decoded) throw new Error('Cannot decode image for face tagging.');
    const result = await auraFaceEmbedRegion(decoded, box);
    return { ...result, embeddingVersion: AURAFACE_EMBEDDING_VERSION };
  }
  return embedFaceRegionForTier(filePath, photoId, box, ai);
}

export async function resetFaceModels(): Promise<void> {
  const { resetAuraFaceModels } = await import('./auraFaceBackend');
  resetAuraFaceModels();
}

export { AURAFACE_EMBEDDING_VERSION as CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
