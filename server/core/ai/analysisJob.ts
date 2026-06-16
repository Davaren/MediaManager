import type { AiProgress, AnalyzeOptions, AnalyzeResult, PhotoRecord, SceneTagScore } from '../../../src/shared/types';
import type { Settings } from '../../../src/shared/types';
import { detectFaces, ensureFaceModels, type DetectedFace } from './faceAnalysis';
import { classifySceneFromDecoded } from './sceneClassification';
import { describePhotoWithCaptionFromDecoded, shouldUseCaptions } from './visionCaption';
import { getAnalysisStore, buildSuggestedTags } from './analysisStore';
import { getFacesStore } from './facesStore';
import { flushAiStores } from './aiStores';
import { getFaceCrop } from './faceCrop';
import { resolvePhotoDiskPath } from '../backups/resolve';
import {
  buildAutoAssignProfiles,
  buildPersonProfiles,
  findBestPersonMatchWithMargin,
  getAutoAssignMatchOptionsFromSettings,
} from './personMatching';
import { getPeopleStore } from './peopleStore';
import { ensureSceneClassifier } from './sceneClassification';
import { normalizeAiSettings, getExpectedEmbeddingVersion } from './aiSettingsMigration';
import { triggerAzureTrainIfNeeded } from './cloud/azureFaceProvider';
import type { FaceProviderContext } from './faceProvider';
import { decodeImageForAnalysis } from './imageDecode';
import { getPerformanceLimits } from './hardwareProfile';
import { analysisStoreSemaphore, applySemaphoreLimits, captionSemaphore } from '../semaphore';
import { resetDhashWorkerPool } from '../dhashWorkerRunner';
import { runPool } from '../workPool';

const MAX_FILE_BYTES = 80 * 1024 * 1024;

interface StepTimings {
  decodeMs: number;
  facesMs: number;
  sceneMs: number;
  captionsMs: number;
  storeMs: number;
  cropsMs: number;
}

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

function logStepTimings(photo: PhotoRecord, timings: StepTimings): void {
  console.info(
    `[analyze] ${photo.name}: decode=${timings.decodeMs}ms faces=${timings.facesMs}ms scene=${timings.sceneMs}ms captions=${timings.captionsMs}ms store=${timings.storeMs}ms crops=${timings.cropsMs}ms`,
  );
}

interface PhotoComputeResult {
  photo: PhotoRecord;
  index: number;
  detected: DetectedFace[];
  sceneTags: SceneTagScore[];
  llmCaption?: string;
  llmTags: string[];
  step: string;
  error?: string;
  timings: StepTimings;
}

async function computePhotoAnalysis(
  photo: PhotoRecord,
  index: number,
  ai: ReturnType<typeof normalizeAiSettings>,
  useCaptions: boolean,
  providerCtx: FaceProviderContext | undefined,
): Promise<PhotoComputeResult> {
  const timings: StepTimings = {
    decodeMs: 0,
    facesMs: 0,
    sceneMs: 0,
    captionsMs: 0,
    storeMs: 0,
    cropsMs: 0,
  };
  let step = 'decode';

  try {
    const decodeStart = Date.now();
    const decoded = await decodeImageForAnalysis(photo.path, photo.id);
    timings.decodeMs = Date.now() - decodeStart;
    if (!decoded) throw new Error('Cannot decode image');

    step = 'faces';
    const facesStart = Date.now();
    const sceneStart = Date.now();
    const captionsStart = Date.now();

    const facesPromise = detectFaces(photo.path, photo.id, ai, providerCtx, decoded).then((r) => {
      timings.facesMs = Date.now() - facesStart;
      return r;
    });
    const scenePromise = classifySceneFromDecoded(decoded, ai.minSceneTagConfidence).then((r) => {
      timings.sceneMs = Date.now() - sceneStart;
      return r;
    });
    // Run captions in parallel with local face/scene work so Ollama is not blocked behind them.
    const captionPromise = useCaptions
      ? captionSemaphore.acquire(() => describePhotoWithCaptionFromDecoded(decoded, ai))
      : Promise.resolve(null);

    const [detected, sceneTags, captionResult] = await Promise.all([
      facesPromise,
      scenePromise,
      captionPromise,
    ]);

    step = 'captions';
    let llmCaption: string | undefined;
    let llmTags: string[] = [];
    if (captionResult) {
      timings.captionsMs = Date.now() - captionsStart;
      llmCaption = captionResult.caption;
      llmTags = captionResult.tags;
    }

    return {
      photo,
      index,
      detected,
      sceneTags,
      llmCaption,
      llmTags,
      step,
      timings,
    };
  } catch (err) {
    return {
      photo,
      index,
      detected: [],
      sceneTags: [],
      llmTags: [],
      step,
      error: String((err as Error)?.message ?? err),
      timings,
    };
  }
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
  const limits = getPerformanceLimits(ai);
  applySemaphoreLimits(limits);
  resetDhashWorkerPool();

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
  if (isCancelled()) {
    onProgress({ phase: 'done', done: 0, total: candidates.length, label: 'Cancelled' });
    return result;
  }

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
  if (isCancelled()) {
    onProgress({ phase: 'done', done: 0, total: candidates.length, label: 'Cancelled' });
    return result;
  }

  let useCaptions = shouldUseCaptions(ai, options);
  if (useCaptions) {
    console.info('[analyze] Captions enabled — remote LLM will run in parallel with face/scene detection');
  }
  const retagKnownPeople = options.force === true && ai.faceAutoAssignEnabled;
  const confirmedPeople = peopleStore.getAll().filter((p) => !p.isPlaceholder);
  const confirmedPersonIds = new Set(confirmedPeople.map((p) => p.id));
  let referenceFaces = facesStore
    .getAll()
    .filter((f) => f.personId && confirmedPersonIds.has(f.personId));
  let matchProfilesCacheKey = '';
  let matchProfilesCache: ReturnType<typeof buildPersonProfiles> = [];

  const errorSamples: string[] = [];
  const stepCounts: Record<string, number> = {};
  let completedCount = 0;

  const computeResults = await runPool(
    candidates,
    limits.analyzePhotoConcurrency,
    async (photo, index) => {
      if (isCancelled()) {
        return {
          photo,
          index,
          detected: [],
          sceneTags: [],
          llmTags: [],
          step: 'cancelled',
          timings: {
            decodeMs: 0,
            facesMs: 0,
            sceneMs: 0,
            captionsMs: 0,
            storeMs: 0,
            cropsMs: 0,
          },
        } satisfies PhotoComputeResult;
      }

      onProgress({
        phase: 'analyzing',
        done: completedCount,
        total: candidates.length,
        label: `Analyzing ${photo.name}`,
        photoId: photo.id,
      });

      return computePhotoAnalysis(photo, index, ai, useCaptions, providerCtx);
    },
    { isCancelled },
  );

  computeResults.sort((a, b) => a.index - b.index);

  for (const computed of computeResults) {
    if (isCancelled()) break;

    const { photo, detected, sceneTags, llmCaption, llmTags, step, error, timings } = computed;

    if (error) {
      stepCounts[step] = (stepCounts[step] ?? 0) + 1;
      if (errorSamples.length < 5) errorSamples.push(`${step}: ${error}`);
      analysisStore.upsert({
        photoId: photo.id,
        sceneTags: [],
        suggestedTags: [],
        faceIds: [],
        analyzedAt: Date.now(),
        sourceMtimeMs: photo.mtimeMs,
        status: 'failed',
        error,
      });
      result.failed++;
      completedCount++;
      onProgress({
        phase: 'photo-done',
        done: completedCount,
        total: candidates.length,
        photoId: photo.id,
        label: photo.name,
      });
      if (ai.debugAnalysisTiming) logStepTimings(photo, timings);
      await yieldEventLoop();
      continue;
    }

    try {
      await analysisStoreSemaphore.acquire(async () => {
        const storeStart = Date.now();
        const queryEmbeddingLength = detected.find((d) => d.embedding.length > 0)?.embedding.length;
        let matchProfiles: ReturnType<typeof buildPersonProfiles> = [];
        if (ai.faceAutoAssignEnabled && ai.faceTier !== 'cloud') {
          const cacheKey = `${embeddingVersion}:${queryEmbeddingLength ?? 'none'}`;
          if (cacheKey !== matchProfilesCacheKey) {
            matchProfilesCache = buildAutoAssignProfiles(peopleStore, {
              forEmbeddingVersion: embeddingVersion,
              queryEmbeddingLength,
              referenceFaces,
            });
            matchProfilesCacheKey = cacheKey;
          }
          matchProfiles = matchProfilesCache;
        }

        const faceRecords = facesStore.replaceForPhoto(
          photo.id,
          detected.map((d) => {
            let personId = d.personId;
            if (ai.faceAutoAssignEnabled && ai.faceTier !== 'cloud' && d.embedding.length > 0) {
              if (retagKnownPeople || !personId) {
                const match = findBestPersonMatchWithMargin(
                  d.embedding,
                  matchProfiles,
                  getAutoAssignMatchOptionsFromSettings(ai),
                );
                if (match) personId = match.personId;
              }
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
          { preservePriorAssignments: !retagKnownPeople },
        );

        referenceFaces = referenceFaces.filter((f) => f.photoId !== photo.id);
        for (const face of faceRecords) {
          if (face.personId && confirmedPersonIds.has(face.personId)) {
            referenceFaces.push(face);
          }
        }
        matchProfilesCacheKey = '';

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

        timings.storeMs = Date.now() - storeStart;

        try {
          const cropsStart = Date.now();
          const location = settings.locations.find((l) => l.id === photo.locationId);
          const diskPath = await resolvePhotoDiskPath(photo, location);
          await Promise.all(
            faceRecords.map((face) => getFaceCrop(face.id, diskPath, face.box, photo.id)),
          );
          timings.cropsMs = Date.now() - cropsStart;
        } catch {
          /* face thumbnails are also generated on first view */
        }

        result.analyzed++;
      });
    } catch (err) {
      const message = String((err as Error)?.message ?? err);
      stepCounts.store = (stepCounts.store ?? 0) + 1;
      if (errorSamples.length < 5) errorSamples.push(`store: ${message}`);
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

    completedCount++;
    onProgress({
      phase: 'photo-done',
      done: completedCount,
      total: candidates.length,
      photoId: photo.id,
      label: photo.name,
    });

    if (ai.debugAnalysisTiming) logStepTimings(photo, timings);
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
