import type { AiSettings, CloudFaceProvider, FaceBox, FaceTier } from '../../../src/shared/types';
import {
  AURAFACE_EMBEDDING_VERSION,
  CLOUD_FACE_EMBEDDING_VERSION,
  FACE_API_EMBEDDING_VERSION,
} from '../../../src/shared/types';
import type { DownloadProgressCallback } from './auraFaceDownload';
import {
  auraFaceDetectAndEmbed,
  ensureAuraFaceModels,
  auraFaceEmbedRegion,
} from './auraFaceBackend';
import { isAuraFaceModelPresent, AURAFACE_MODELS } from './auraFaceDownload';
import {
  ensureFaceApiModels,
  faceApiDetectAndEmbed,
  faceApiDetectAndEmbedFromDecoded,
  faceApiEmbedRegion,
  isFaceApiReady,
} from './faceApiBackend';
import {
  awsDetectAndEmbed,
  ensureAwsReady,
  checkAwsRekognitionStatus,
} from './cloud/awsRekognitionProvider';
import {
  azureDetectAndEmbed,
  ensureAzureReady,
  checkAzureFaceStatus,
} from './cloud/azureFaceProvider';
import { decodeImageForAnalysis, decodedToJpegBytes, type DecodedImage } from './imageDecode';
import { normalizeAiSettings, isClipModelCached } from './aiSettingsMigration';

export interface DetectedFaceResult {
  box: FaceBox;
  confidence: number;
  embedding: number[];
  embeddingVersion: number;
  externalFaceId?: string;
  externalProvider?: CloudFaceProvider;
  personId?: string;
}

export interface LocalFaceStatus {
  ready: boolean;
  error?: string;
}

export interface FaceProviderContext {
  persistSettings?: (patch: Partial<AiSettings>) => Promise<void>;
}

function mergeAi(settings: Partial<AiSettings> | AiSettings): AiSettings {
  return normalizeAiSettings(settings);
}

export function isEnhancedReady(): boolean {
  return AURAFACE_MODELS.filter((m) => m.expectedBytes > 0).every((m) => isAuraFaceModelPresent(m));
}

export async function ensureFaceModelsForTier(
  ai: AiSettings,
  onProgress?: DownloadProgressCallback,
  ctx?: FaceProviderContext,
): Promise<void> {
  const settings = mergeAi(ai);
  if (settings.faceTier === 'essential') {
    await ensureFaceApiModels(onProgress);
    return;
  }
  if (settings.faceTier === 'enhanced') {
    await ensureAuraFaceModels(onProgress);
    return;
  }
  const persist = async (patch: Partial<AiSettings>) => {
    if (ctx?.persistSettings) await ctx.persistSettings(patch);
  };
  if (settings.cloudFaceProvider === 'azure-face') {
    await ensureAzureReady(settings, onProgress, async (id) => persist({ azurePersonGroupId: id }));
  } else {
    await ensureAwsReady(settings, onProgress, async (id) => persist({ awsRekognitionCollectionId: id }));
  }
}

export async function detectFacesForTier(
  filePath: string,
  photoId: string,
  ai: AiSettings,
  ctx?: FaceProviderContext,
  decoded?: DecodedImage | null,
): Promise<DetectedFaceResult[]> {
  const settings = mergeAi(ai);
  if (settings.faceTier === 'essential') {
    const faces = decoded
      ? await faceApiDetectAndEmbedFromDecoded(decoded)
      : await faceApiDetectAndEmbed(filePath, photoId);
    return faces.map((f) => ({
      ...f,
      embeddingVersion: FACE_API_EMBEDDING_VERSION,
    }));
  }
  if (settings.faceTier === 'enhanced') {
    const image = decoded ?? (await decodeImageForAnalysis(filePath, photoId));
    if (!image) return [];
    const faces = await auraFaceDetectAndEmbed(image);
    return faces.map((f) => ({
      box: f.box,
      confidence: f.confidence,
      embedding: f.embedding,
      embeddingVersion: AURAFACE_EMBEDDING_VERSION,
    }));
  }
  const persist = async (patch: Partial<AiSettings>) => {
    if (ctx?.persistSettings) await ctx.persistSettings(patch);
  };
  if (settings.cloudFaceProvider === 'azure-face') {
    return azureDetectAndEmbed(filePath, photoId, settings, async (id) => persist({ azurePersonGroupId: id }), decoded);
  }
  return awsDetectAndEmbed(filePath, photoId, settings, async (id) =>
    persist({ awsRekognitionCollectionId: id }),
  );
}

export async function embedFaceRegionForTier(
  filePath: string,
  photoId: string,
  box: FaceBox,
  ai: AiSettings,
): Promise<{ embedding: number[]; confidence: number; embeddingVersion: number }> {
  const settings = mergeAi(ai);
  if (settings.faceTier === 'essential') {
    const r = await faceApiEmbedRegion(filePath, photoId, box);
    return { ...r, embeddingVersion: FACE_API_EMBEDDING_VERSION };
  }
  if (settings.faceTier === 'enhanced') {
    const decoded = await decodeImageForAnalysis(filePath, photoId);
    if (!decoded) throw new Error('Cannot decode image for face tagging.');
    const r = await auraFaceEmbedRegion(decoded, box);
    return { ...r, embeddingVersion: AURAFACE_EMBEDDING_VERSION };
  }
  throw new Error('Manual face embedding is not supported for cloud face providers.');
}

export async function checkCloudFaceStatus(ai: AiSettings): Promise<{
  provider: CloudFaceProvider;
  available: boolean;
  collectionReady?: boolean;
  error?: string;
}> {
  const settings = mergeAi(ai);
  if (settings.cloudFaceProvider === 'azure-face') {
    const s = await checkAzureFaceStatus(settings);
    return { provider: 'azure-face', ...s };
  }
  const s = await checkAwsRekognitionStatus(settings);
  return { provider: 'aws-rekognition', ...s };
}

export function getModelInstallStatus(ai: AiSettings): {
  faceTier: FaceTier;
  essentialReady: boolean;
  enhancedReady: boolean;
  clipReady: boolean;
} {
  const settings = mergeAi(ai);
  return {
    faceTier: settings.faceTier,
    essentialReady: isFaceApiReady(),
    enhancedReady: isEnhancedReady(),
    clipReady: isClipModelCached(),
  };
}
