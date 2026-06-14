import {
  RekognitionClient,
  CreateCollectionCommand,
  DescribeCollectionCommand,
  IndexFacesCommand,
  SearchFacesByImageCommand,
} from '@aws-sdk/client-rekognition';
import type { AiSettings, CloudFaceProvider, FaceBox } from '../../../../src/shared/types';
import { CLOUD_FACE_EMBEDDING_VERSION } from '../../../../src/shared/types';
import type { DetectedFaceResult } from '../faceProvider';
import type { DownloadProgressCallback } from '../auraFaceDownload';
import { imagePathToJpegBytes } from '../imageDecode';
import { getFacesStore } from '../facesStore';
import { getPeopleStore } from '../peopleStore';

const PROVIDER: CloudFaceProvider = 'aws-rekognition';
const MATCH_THRESHOLD = 85;

function createClient(ai: AiSettings): RekognitionClient {
  const region = ai.awsRegion ?? 'us-east-1';
  if (ai.awsAccessKeyId && ai.awsSecretAccessKey) {
    return new RekognitionClient({
      region,
      credentials: {
        accessKeyId: ai.awsAccessKeyId,
        secretAccessKey: ai.awsSecretAccessKey,
      },
    });
  }
  return new RekognitionClient({ region });
}

function awsBoxToFaceBox(box: { Left?: number; Top?: number; Width?: number; Height?: number }): FaceBox {
  return {
    x: box.Left ?? 0,
    y: box.Top ?? 0,
    w: box.Width ?? 0,
    h: box.Height ?? 0,
  };
}

export async function ensureAwsCollection(
  ai: AiSettings,
  onPersistCollectionId: (id: string) => Promise<void>,
): Promise<string> {
  const client = createClient(ai);
  let collectionId = ai.awsRekognitionCollectionId;
  if (!collectionId) {
    collectionId = `media-manager-${Date.now()}`;
    await client.send(new CreateCollectionCommand({ CollectionId: collectionId }));
    await onPersistCollectionId(collectionId);
  } else {
    try {
      await client.send(new DescribeCollectionCommand({ CollectionId: collectionId }));
    } catch {
      await client.send(new CreateCollectionCommand({ CollectionId: collectionId }));
    }
  }
  return collectionId;
}

export async function checkAwsRekognitionStatus(ai: AiSettings): Promise<{
  available: boolean;
  collectionReady?: boolean;
  error?: string;
}> {
  try {
    const client = createClient(ai);
    if (!ai.awsRekognitionCollectionId) {
      return { available: true, collectionReady: false };
    }
    await client.send(
      new DescribeCollectionCommand({ CollectionId: ai.awsRekognitionCollectionId }),
    );
    return { available: true, collectionReady: true };
  } catch (err) {
    return { available: false, error: String((err as Error)?.message ?? err) };
  }
}

async function resolveAwsPersonMatch(
  client: RekognitionClient,
  collectionId: string,
  bytes: Buffer,
  faceId: string,
  ai: AiSettings,
): Promise<string | undefined> {
  const facesStore = getFacesStore();
  const peopleStore = getPeopleStore();

  const existing = facesStore.getAll().find((f) => f.externalFaceId === faceId);
  if (existing?.personId) return existing.personId;

  const search = await client.send(
    new SearchFacesByImageCommand({
      CollectionId: collectionId,
      Image: { Bytes: bytes },
      FaceMatchThreshold: MATCH_THRESHOLD,
      MaxFaces: 5,
    }),
  );

  for (const match of search.FaceMatches ?? []) {
    if (!match.Face?.FaceId || match.Face.FaceId === faceId) continue;
    const matched = facesStore.getAll().find((f) => f.externalFaceId === match.Face?.FaceId);
    if (matched?.personId) return matched.personId;
  }

  if (!ai.faceAutoAssignEnabled) return undefined;

  const person = peopleStore.createPlaceholder(undefined);
  peopleStore.update(person.id, {
    externalPersonId: faceId,
    externalProvider: PROVIDER,
  });
  return person.id;
}

export async function awsDetectAndEmbed(
  filePath: string,
  photoId: string,
  ai: AiSettings,
  onPersistCollectionId?: (id: string) => Promise<void>,
): Promise<DetectedFaceResult[]> {
  const bytes = await imagePathToJpegBytes(filePath, photoId);
  if (!bytes) return [];

  const persist = onPersistCollectionId ?? (async () => {});
  const collectionId = await ensureAwsCollection(ai, persist);
  const client = createClient(ai);

  const indexed = await client.send(
    new IndexFacesCommand({
      CollectionId: collectionId,
      Image: { Bytes: bytes },
      ExternalImageId: photoId,
      MaxFaces: 20,
      DetectionAttributes: ['DEFAULT'],
    }),
  );

  const results: DetectedFaceResult[] = [];

  for (const record of indexed.FaceRecords ?? []) {
    const awsFace = record.Face;
    if (!awsFace?.FaceId || !awsFace.BoundingBox) continue;
    const box = awsBoxToFaceBox(awsFace.BoundingBox);

    let personId: string | undefined;
    if (ai.faceAutoAssignEnabled) {
      personId = await resolveAwsPersonMatch(client, collectionId, bytes, awsFace.FaceId, ai);
    }

    results.push({
      box,
      confidence: (awsFace.Confidence ?? 0) / 100,
      embedding: [],
      embeddingVersion: CLOUD_FACE_EMBEDDING_VERSION,
      externalFaceId: awsFace.FaceId,
      externalProvider: PROVIDER,
      personId,
    });
  }

  return results;
}

export async function ensureAwsReady(
  ai: AiSettings,
  onProgress?: DownloadProgressCallback,
  onPersistCollectionId?: (id: string) => Promise<void>,
): Promise<void> {
  onProgress?.('Connecting to AWS Rekognition', 0, 1);
  await ensureAwsCollection(ai, onPersistCollectionId ?? (async () => {}));
  onProgress?.('AWS Rekognition ready', 1, 1);
}
