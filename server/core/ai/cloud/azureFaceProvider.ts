import type { AiSettings, CloudFaceProvider, FaceBox } from '../../../../src/shared/types';
import { CLOUD_FACE_EMBEDDING_VERSION } from '../../../../src/shared/types';
import type { DetectedFaceResult } from '../faceProvider';
import type { DownloadProgressCallback } from '../auraFaceDownload';
import { decodeImageForAnalysis, decodedToJpegBytes, imagePathToJpegBytes, type DecodedImage } from '../imageDecode';
import { getFacesStore } from '../facesStore';
import { getPeopleStore } from '../peopleStore';

const PROVIDER: CloudFaceProvider = 'azure-face';
const API_VERSION = 'v1.2';
const IDENTIFY_BATCH_SIZE = 10;

function endpointBase(ai: AiSettings): string {
  const base = ai.azureFaceEndpoint?.replace(/\/$/, '') ?? '';
  if (!base) throw new Error('Azure Face endpoint is required.');
  return `${base}/face/${API_VERSION}`;
}

function headers(ai: AiSettings): Record<string, string> {
  const key = ai.azureFaceApiKey ?? '';
  if (!key) throw new Error('Azure Face API key is required.');
  return { 'Ocp-Apim-Subscription-Key': key };
}

function azureBoxToFaceBox(
  rect: { left: number; top: number; width: number; height: number },
  imgW: number,
  imgH: number,
): FaceBox {
  return {
    x: rect.left / imgW,
    y: rect.top / imgH,
    w: rect.width / imgW,
    h: rect.height / imgH,
  };
}

export async function ensureAzurePersonGroup(
  ai: AiSettings,
  onPersistGroupId: (id: string) => Promise<void>,
): Promise<string> {
  let groupId = ai.azurePersonGroupId;
  if (!groupId) {
    groupId = `media-manager-${Date.now()}`;
    const res = await fetch(`${endpointBase(ai)}/persongroups/${groupId}`, {
      method: 'PUT',
      headers: { ...headers(ai), 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: groupId, recognitionModel: 'recognition_04' }),
    });
    if (!res.ok && res.status !== 409) {
      throw new Error(`Azure create person group failed: HTTP ${res.status}`);
    }
    await onPersistGroupId(groupId);
  }
  return groupId;
}

export async function checkAzureFaceStatus(ai: AiSettings): Promise<{
  available: boolean;
  collectionReady?: boolean;
  error?: string;
}> {
  try {
    if (!ai.azureFaceEndpoint || !ai.azureFaceApiKey) {
      return { available: false, error: 'Endpoint and API key required' };
    }
    if (!ai.azurePersonGroupId) {
      return { available: true, collectionReady: false };
    }
    const res = await fetch(`${endpointBase(ai)}/persongroups/${ai.azurePersonGroupId}`, {
      headers: headers(ai),
    });
    if (!res.ok) {
      return { available: false, error: `HTTP ${res.status}` };
    }
    return { available: true, collectionReady: true };
  } catch (err) {
    return { available: false, error: String((err as Error)?.message ?? err) };
  }
}

async function batchIdentifyFaces(
  ai: AiSettings,
  groupId: string,
  faceIds: string[],
): Promise<Map<string, string | undefined>> {
  const personByFaceId = new Map<string, string | undefined>();
  if (faceIds.length === 0) return personByFaceId;

  const peopleStore = getPeopleStore();
  for (let i = 0; i < faceIds.length; i += IDENTIFY_BATCH_SIZE) {
    const batch = faceIds.slice(i, i + IDENTIFY_BATCH_SIZE);
    const identifyUrl = new URL(`${endpointBase(ai)}/identify`);
    identifyUrl.searchParams.set('personGroupId', groupId);
    const identifyRes = await fetch(identifyUrl.toString(), {
      method: 'POST',
      headers: { ...headers(ai), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        faceIds: batch,
        maxNumOfCandidatesReturned: 1,
        confidenceThreshold: 0.5,
      }),
    });
    if (!identifyRes.ok) continue;

    const identified = (await identifyRes.json()) as Array<{
      faceId?: string;
      candidates?: Array<{ personId: string }>;
    }>;
    for (const entry of identified) {
      if (!entry.faceId) continue;
      const azurePersonId = entry.candidates?.[0]?.personId;
      if (!azurePersonId) {
        personByFaceId.set(entry.faceId, undefined);
        continue;
      }
      const person = peopleStore
        .getAll()
        .find((p) => p.externalPersonId === azurePersonId && p.externalProvider === PROVIDER);
      personByFaceId.set(entry.faceId, person?.id);
    }
  }
  return personByFaceId;
}

export async function azureDetectAndEmbed(
  filePath: string,
  photoId: string,
  ai: AiSettings,
  onPersistGroupId?: (id: string) => Promise<void>,
  preDecoded?: DecodedImage | null,
): Promise<DetectedFaceResult[]> {
  const decoded = preDecoded ?? (await decodeImageForAnalysis(filePath, photoId));
  const bytes = decoded
    ? await decodedToJpegBytes(decoded)
    : await imagePathToJpegBytes(filePath, photoId);
  if (!bytes) return [];

  const imgW = decoded?.width ?? 1280;
  const imgH = decoded?.height ?? 1280;

  const persist = onPersistGroupId ?? (async () => {});
  const groupId = await ensureAzurePersonGroup(ai, persist);

  const detectUrl = new URL(`${endpointBase(ai)}/detect`);
  detectUrl.searchParams.set('detectionModel', 'detection_03');
  detectUrl.searchParams.set('recognitionModel', 'recognition_04');
  detectUrl.searchParams.set('returnFaceId', 'true');

  const detectRes = await fetch(detectUrl.toString(), {
    method: 'POST',
    headers: { ...headers(ai), 'Content-Type': 'application/octet-stream' },
    body: bytes as unknown as BodyInit,
  });

  if (!detectRes.ok) return [];

  const faces = (await detectRes.json()) as Array<{
    faceId?: string;
    faceRectangle: { left: number; top: number; width: number; height: number };
  }>;

  const peopleStore = getPeopleStore();
  const validFaces = faces.filter((f) => f.faceId);
  const personByFaceId =
    ai.faceAutoAssignEnabled && validFaces.length > 0
      ? await batchIdentifyFaces(
          ai,
          groupId,
          validFaces.map((f) => f.faceId!),
        )
      : new Map<string, string | undefined>();

  const results: DetectedFaceResult[] = [];

  for (const face of validFaces) {
    const faceId = face.faceId!;
    const box = azureBoxToFaceBox(face.faceRectangle, imgW, imgH);

    let personId: string | undefined;
    if (ai.faceAutoAssignEnabled) {
      personId = personByFaceId.get(faceId);
      if (!personId) {
        const person = peopleStore.createPlaceholder(undefined);
        peopleStore.update(person.id, {
          externalPersonId: faceId,
          externalProvider: PROVIDER,
        });
        personId = person.id;
      }
    }

    results.push({
      box,
      confidence: 0.85,
      embedding: [],
      embeddingVersion: CLOUD_FACE_EMBEDDING_VERSION,
      externalFaceId: faceId,
      externalProvider: PROVIDER,
      personId,
    });
  }

  void getFacesStore;
  return results;
}

export async function ensureAzureReady(
  ai: AiSettings,
  onProgress?: DownloadProgressCallback,
  onPersistGroupId?: (id: string) => Promise<void>,
): Promise<void> {
  onProgress?.('Connecting to Azure Face', 0, 1);
  await ensureAzurePersonGroup(ai, onPersistGroupId ?? (async () => {}));
  onProgress?.('Azure Face ready', 1, 1);
}

export async function triggerAzureTrainIfNeeded(ai: AiSettings): Promise<void> {
  if (!ai.azurePersonGroupId || !ai.azureFaceEndpoint || !ai.azureFaceApiKey) return;
  await fetch(`${endpointBase(ai)}/persongroups/${ai.azurePersonGroupId}/train`, {
    method: 'POST',
    headers: headers(ai),
  });
}
