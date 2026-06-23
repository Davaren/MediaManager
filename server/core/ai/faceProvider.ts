import type { AiSettings, CloudFaceProvider, FaceBox, FaceRecord, FaceTier, MediaKind } from '../../../src/shared/types';
import {
  AURAFACE_EMBEDDING_VERSION,
  CLOUD_FACE_EMBEDDING_VERSION,
  DETECTION_ONLY_EMBEDDING_VERSION,
  FACE_API_EMBEDDING_VERSION,
} from '../../../src/shared/types';
import type { DownloadProgressCallback } from './auraFaceDownload';
import { isAuraFaceModelPresent, AURAFACE_MODELS } from './auraFaceDownload';
import { isNsfwModelPresent } from './nsfwModelDownload';
import {
  embeddedModelBytes,
  getEmbeddedChatDownloadProgress,
  isEmbeddedChatReady,
  resolveDesktopEmbeddedProfile,
} from './embeddedLlm/download';
import {
  ensureFaceApiModels,
  faceApiDetectAndEmbed,
  faceApiDetectAndEmbedFromDecoded,
  faceApiDetectOnlyFromDecoded,
  faceApiEmbedRegion,
  isFaceApiReady,
} from './faceApiBackend';
// onnxruntime (auraFaceBackend) and the cloud face SDKs (AWS/Azure) are imported
// lazily inside the functions that use them so they stay off the startup path.
import { decodeImageForAnalysis, type DecodedImage } from './imageDecode';
import { decodeVideoPosterFrame } from './videoFrameDecode';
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

export interface FacePipelineOptions {
  /** When false, run detection only and return empty embeddings. Default true. */
  embed?: boolean;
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
  options?: FacePipelineOptions,
): Promise<void> {
  const settings = mergeAi(ai);
  const embed = options?.embed !== false;
  if (settings.faceTier === 'essential') {
    await ensureFaceApiModels(onProgress, { embed });
    return;
  }
  if (settings.faceTier === 'enhanced') {
    const { ensureAuraFaceModels } = await import('./auraFaceBackend');
    await ensureAuraFaceModels(onProgress, { embed });
    return;
  }
  const persist = async (patch: Partial<AiSettings>) => {
    if (ctx?.persistSettings) await ctx.persistSettings(patch);
  };
  if (settings.cloudFaceProvider === 'azure-face') {
    const { ensureAzureReady } = await import('./cloud/azureFaceProvider');
    await ensureAzureReady(settings, onProgress, async (id) => persist({ azurePersonGroupId: id }));
  } else {
    const { ensureAwsReady } = await import('./cloud/awsRekognitionProvider');
    await ensureAwsReady(settings, onProgress, async (id) => persist({ awsRekognitionCollectionId: id }));
  }
}

export async function detectFacesForTier(
  filePath: string,
  photoId: string,
  ai: AiSettings,
  ctx?: FaceProviderContext,
  decoded?: DecodedImage | null,
  options?: FacePipelineOptions,
): Promise<DetectedFaceResult[]> {
  const settings = mergeAi(ai);
  const embed = options?.embed !== false;
  if (settings.faceTier === 'essential') {
    if (!embed) {
      const image = decoded ?? (await decodeImageForAnalysis(filePath, photoId));
      if (!image) return [];
      const faces = await faceApiDetectOnlyFromDecoded(image);
      return faces.map((f) => ({
        box: f.box,
        confidence: f.confidence,
        embedding: [],
        embeddingVersion: DETECTION_ONLY_EMBEDDING_VERSION,
      }));
    }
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
    const { auraFaceDetectOnly, auraFaceDetectAndEmbed } = await import('./auraFaceBackend');
    if (!embed) {
      const faces = await auraFaceDetectOnly(image);
      return faces.map((f) => ({
        box: f.box,
        confidence: f.confidence,
        embedding: [],
        embeddingVersion: DETECTION_ONLY_EMBEDDING_VERSION,
      }));
    }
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
    const { azureDetectAndEmbed } = await import('./cloud/azureFaceProvider');
    return azureDetectAndEmbed(filePath, photoId, settings, async (id) => persist({ azurePersonGroupId: id }), decoded);
  }
  const { awsDetectAndEmbed } = await import('./cloud/awsRekognitionProvider');
  return awsDetectAndEmbed(filePath, photoId, settings, async (id) =>
    persist({ awsRekognitionCollectionId: id }),
  );
}

export async function embedFaceRegionForTier(
  filePath: string,
  photoId: string,
  box: FaceBox,
  ai: AiSettings,
  mediaKind: MediaKind = 'photo',
): Promise<{ embedding: number[]; confidence: number; embeddingVersion: number }> {
  const settings = mergeAi(ai);
  if (settings.faceTier === 'essential') {
    const r = await faceApiEmbedRegion(filePath, photoId, box, mediaKind);
    return { ...r, embeddingVersion: FACE_API_EMBEDDING_VERSION };
  }
  if (settings.faceTier === 'enhanced') {
    const decoded =
      mediaKind === 'video'
        ? await decodeVideoPosterFrame(filePath)
        : await decodeImageForAnalysis(filePath, photoId);
    if (!decoded) throw new Error('Cannot decode image for face tagging.');
    const { auraFaceEmbedRegion } = await import('./auraFaceBackend');
    const r = await auraFaceEmbedRegion(decoded, box);
    return { ...r, embeddingVersion: AURAFACE_EMBEDDING_VERSION };
  }
  throw new Error('Manual face embedding is not supported for cloud face providers.');
}

export async function embedExistingFacesForTier(
  filePath: string,
  photoId: string,
  existingFaces: FaceRecord[],
  ai: AiSettings,
  mediaKind: MediaKind = 'photo',
): Promise<DetectedFaceResult[]> {
  const settings = mergeAi(ai);
  if (settings.faceTier === 'cloud') {
    throw new Error('Embedding existing faces is not supported for cloud face providers.');
  }
  const results: DetectedFaceResult[] = [];
  for (const face of existingFaces) {
    const { embedding, confidence, embeddingVersion } = await embedFaceRegionForTier(
      filePath,
      photoId,
      face.box,
      ai,
      mediaKind,
    );
    results.push({
      box: face.box,
      confidence: confidence ?? face.confidence,
      embedding,
      embeddingVersion,
      ...(face.personId ? { personId: face.personId } : {}),
      ...(face.externalFaceId ? { externalFaceId: face.externalFaceId } : {}),
      ...(face.externalProvider ? { externalProvider: face.externalProvider } : {}),
    });
  }
  return results;
}

export async function checkCloudFaceStatus(ai: AiSettings): Promise<{
  provider: CloudFaceProvider;
  available: boolean;
  collectionReady?: boolean;
  error?: string;
}> {
  const settings = mergeAi(ai);
  if (settings.cloudFaceProvider === 'azure-face') {
    const { checkAzureFaceStatus } = await import('./cloud/azureFaceProvider');
    const s = await checkAzureFaceStatus(settings);
    return { provider: 'azure-face', ...s };
  }
  const { checkAwsRekognitionStatus } = await import('./cloud/awsRekognitionProvider');
  const s = await checkAwsRekognitionStatus(settings);
  return { provider: 'aws-rekognition', ...s };
}

export function getModelInstallStatus(ai: AiSettings): {
  faceTier: FaceTier;
  essentialReady: boolean;
  enhancedReady: boolean;
  clipReady: boolean;
  nsfwModelReady: boolean;
  embeddedChatReady: boolean;
  embeddedChatModel?: string;
  embeddedChatBytes?: number;
  embeddedChatDownloadProgress?: { label: string; done: number; total: number };
} {
  const settings = mergeAi(ai);
  const chatModel = settings.aiModalityProviders?.chat?.provider?.model;
  const profile = resolveDesktopEmbeddedProfile(chatModel);
  return {
    faceTier: settings.faceTier,
    essentialReady: isFaceApiReady(),
    enhancedReady: isEnhancedReady(),
    clipReady: isClipModelCached(),
    nsfwModelReady: isNsfwModelPresent(),
    embeddedChatReady: isEmbeddedChatReady(false, chatModel),
    embeddedChatModel: profile.label,
    embeddedChatBytes: embeddedModelBytes(profile.modelId) || undefined,
    embeddedChatDownloadProgress: getEmbeddedChatDownloadProgress(),
  };
}
