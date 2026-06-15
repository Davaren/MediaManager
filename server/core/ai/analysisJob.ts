import type { AiProgress, AnalyzeOptions, AnalyzeResult, PhotoRecord } from '../../../src/shared/types';
import { DEFAULT_AI_SETTINGS } from '../../../src/shared/types';
import type { Settings } from '../../../src/shared/types';
import { detectFaces, ensureFaceModels } from './faceAnalysis';
import { classifyScene } from './sceneClassification';
import { describePhotoWithCaptionProvider, shouldUseCaptions } from './visionCaption';
import { getAnalysisStore, buildSuggestedTags } from './analysisStore';
import { getFacesStore } from './facesStore';
import { flushAiStores } from './aiStores';
import { getFaceCrop } from './faceCrop';
import { resolvePhotoDiskPath } from '../backups/resolve';
import {
  buildPersonProfiles,
  findBestPersonMatchWithMargin,
} from './personMatching';
import { getPeopleStore } from './peopleStore';
import { ensureSceneClassifier } from './sceneClassification';
import { agentLog } from './debugLog';
import { normalizeAiSettings, getExpectedEmbeddingVersion } from './aiSettingsMigration';
import { triggerAzureTrainIfNeeded } from './cloud/azureFaceProvider';
import type { FaceProviderContext } from './faceProvider';

const MAX_FILE_BYTES = 80 * 1024 * 1024;

function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function photoNeedsAnalysis(
  photoId: string,
  mtimeMs: number,
  force: boolean | undefined,
  expectedEmbeddingVersion: number,
  analysisStore: ReturnType<typeof getAnalysisStore>,
  facesStore: ReturnType<typeof getFacesStore>,
): boolean {
  if (force === true) return true;
  if (analysisStore.needsAnalysis(photoId, mtimeMs, false)) return true;

  const entry = analysisStore.get(photoId);
  if (entry?.status !== 'done') return false;

  const faces = facesStore.getByPhoto(photoId);
  if (faces.length === 0) return false;

  return faces.some((face) => (face.embeddingVersion ?? 0) !== expectedEmbeddingVersion);
}

export async function runAnalysisJob(
  photos: PhotoRecord[],
  settings: Settings,
  options: AnalyzeOptions,
  onProgress: (p: AiProgress) => void,
  isCancelled: () => boolean,
  providerCtx?: FaceProviderContext,
): Promise<AnalyzeResult> {
  const ai = normalizeAiSettings(settings.ai);
  const analysisStore = getAnalysisStore();
  const facesStore = getFacesStore();
  const peopleStore = getPeopleStore();
  const embeddingVersion = getExpectedEmbeddingVersion(ai);

  const candidates = photos.filter((p) => {
    if (p.kind !== 'photo') return false;
    if (p.size > MAX_FILE_BYTES) return false;
    if (options.photoIds && !options.photoIds.includes(p.id)) return false;
    return photoNeedsAnalysis(
      p.id,
      p.mtimeMs,
      options.force,
      embeddingVersion,
      analysisStore,
      facesStore,
    );
  });

  const result: AnalyzeResult = { analyzed: 0, skipped: photos.length - candidates.length, failed: 0 };

  agentLog(
    'analysisJob.ts:start',
    'analysis job started',
    {
      totalPhotos: photos.length,
      candidates: candidates.length,
      skipped: result.skipped,
      force: !!options.force,
      faceTier: ai.faceTier,
      captionProvider: ai.captionProvider,
    },
    'H-filter',
  );

  if (candidates.length === 0) {
    onProgress({
      phase: 'done',
      done: 0,
      total: 0,
      label: options.force
        ? 'No matching photos to analyze'
        : 'All photos already analyzed — enable re-analyze to run again',
    });
    return result;
  }

  onProgress({ phase: 'loading-models', done: 0, total: candidates.length, label: 'Loading AI models' });
  if (isCancelled()) return result;

  try {
    await Promise.all([
      ensureFaceModels(
        (label, done, total) => {
          onProgress({
            phase: 'loading-models',
            done,
            total: Math.max(total, 1),
            label,
          });
        },
        ai,
        providerCtx,
      ),
      ensureSceneClassifier(),
    ]);
  } catch (err) {
    const message = String((err as Error)?.message ?? err);
    onProgress({ phase: 'done', done: 0, total: candidates.length, label: `Failed: ${message}` });
    throw new Error(`AI model loading failed: ${message}`);
  }
  if (isCancelled()) return result;

  const useCaptions = shouldUseCaptions(ai, options);
  const confirmedPeople = peopleStore.getAll().filter((p) => !p.isPlaceholder);
  const referenceFaces = facesStore
    .getAll()
    .filter((f) => f.personId && confirmedPeople.some((p) => p.id === f.personId));
  const profiles =
    ai.faceTier === 'cloud'
      ? []
      : buildPersonProfiles(referenceFaces, confirmedPeople, embeddingVersion);

  const errorSamples: string[] = [];
  const stepCounts: Record<string, number> = {};

  for (let i = 0; i < candidates.length; i++) {
    if (isCancelled()) break;

    const photo = candidates[i];
    onProgress({
      phase: 'analyzing',
      done: i,
      total: candidates.length,
      label: `Analyzing ${photo.name}`,
      photoId: photo.id,
    });

    let step = 'faces';
    try {
      const detected = await detectFaces(photo.path, photo.id, ai, providerCtx);
      step = 'scene';
      const sceneTags = await classifyScene(photo.path, photo.id, ai.minSceneTagConfidence);

      step = 'captions';
      let llmCaption: string | undefined;
      let llmTags: string[] = [];
      if (useCaptions) {
        const sceneHints = sceneTags
          .slice()
          .sort((a, b) => b.score - a.score)
          .slice(0, 4)
          .map((t) => t.tag);
        const captionResult = await describePhotoWithCaptionProvider(photo.path, photo.id, ai, {
          sceneHints,
        });
        if (captionResult) {
          llmCaption = captionResult.caption;
          llmTags = captionResult.tags;
        }
      }

      step = 'store';
      const faceRecords = facesStore.replaceForPhoto(
        photo.id,
        detected.map((d) => {
          let personId = d.personId;
          if (!personId && ai.faceAutoAssignEnabled && ai.faceTier !== 'cloud' && d.embedding.length > 0) {
            const match = findBestPersonMatchWithMargin(d.embedding, profiles, {
              minScore: ai.faceAutoAssignMinScore,
              minMargin: ai.faceMatchMinMargin,
            });
            if (match) personId = match.personId;
          }
          return {
            box: d.box,
            embedding: d.embedding,
            confidence: d.confidence,
            embeddingVersion: d.embeddingVersion,
            ...(d.externalFaceId ? { externalFaceId: d.externalFaceId } : {}),
            ...(d.externalProvider ? { externalProvider: d.externalProvider } : {}),
            ...(personId ? { personId } : {}),
          };
        }),
      );

      const suggestedFromScene = buildSuggestedTags(sceneTags, ai.minSceneTagConfidence);
      const suggestedTags = [...new Set([...suggestedFromScene, ...llmTags])];

      analysisStore.upsert({
        photoId: photo.id,
        sceneTags,
        suggestedTags,
        faceIds: faceRecords.map((f) => f.id),
        analyzedAt: Date.now(),
        sourceMtimeMs: photo.mtimeMs,
        ...(llmCaption ? { ollamaCaption: llmCaption } : {}),
        status: 'done',
      });

      try {
        const location = settings.locations.find((l) => l.id === photo.locationId);
        const diskPath = await resolvePhotoDiskPath(photo, location);
        for (const face of faceRecords) {
          await getFaceCrop(face.id, diskPath, face.box, photo.id);
        }
      } catch {
        /* face thumbnails are also generated on first view */
      }

      result.analyzed++;
    } catch (err) {
      const message = String((err as Error)?.message ?? err);
      stepCounts[step] = (stepCounts[step] ?? 0) + 1;
      if (errorSamples.length < 5) errorSamples.push(`${step}: ${message}`);
      analysisStore.upsert({
        photoId: photo.id,
        sceneTags: [],
        suggestedTags: [],
        faceIds: [],
        analyzedAt: Date.now(),
        sourceMtimeMs: photo.mtimeMs,
        status: 'failed',
        error: message,
      });
      result.failed++;
    }

    onProgress({
      phase: 'photo-done',
      done: i + 1,
      total: candidates.length,
      photoId: photo.id,
      label: photo.name,
    });

    await yieldEventLoop();
  }

  if (ai.faceTier === 'cloud' && ai.cloudFaceProvider === 'azure-face') {
    try {
      await triggerAzureTrainIfNeeded(ai);
    } catch {
      /* training is best-effort */
    }
  }

  await flushAiStores();

  onProgress({
    phase: 'done',
    done: candidates.length,
    total: candidates.length,
    label: 'Done',
  });

  return result;
}

export async function runReembedJob(
  photos: PhotoRecord[],
  settings: Settings,
  onProgress: (p: AiProgress) => void,
  isCancelled: () => boolean,
  providerCtx?: FaceProviderContext,
): Promise<AnalyzeResult> {
  const analysisStore = getAnalysisStore();
  const analyzed = photos.filter(
    (p) => p.kind === 'photo' && p.size <= MAX_FILE_BYTES && analysisStore.get(p.id)?.status === 'done',
  );

  return runAnalysisJob(
    photos,
    settings,
    { photoIds: analyzed.map((p) => p.id), force: true, useCaptions: false },
    onProgress,
    isCancelled,
    providerCtx,
  );
}
