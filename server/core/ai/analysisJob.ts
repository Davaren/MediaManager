import type {
  AiProgress,
  AnalyzeOptions,
  AnalyzeResult,
  FaceRecord,
  PhotoRecord,
  SceneTagScore,
} from '../../../src/shared/types';
import type { Settings } from '../../../src/shared/types';
import { detectFaces, ensureFaceModels, type DetectedFace } from './faceAnalysis';
import { classifySceneFromDecoded } from './sceneClassification';
import { describePhotoWithCaptionFromDecoded, shouldUseCaptions } from './visionCaption';
import { getAnalysisStore, buildSuggestedTags } from './analysisStore';
import { getFacesStore } from './facesStore';
import { flushAiStores } from './aiStores';
import { getFaceCrop, getFaceCropFromDecoded } from './faceCrop';
import { resolvePhotoDiskPath } from '../backups/resolve';
import { resolveEffectivePhotoPath, getEditUpdatedAt } from '../edits';
import {
  buildAutoAssignProfiles,
  buildPersonProfiles,
  findBestPersonMatchWithMargin,
  getAutoAssignMatchOptionsFromSettings,
} from './personMatching';
import { getPeopleStore } from './peopleStore';
import { syncAllPersonAvatarEmbeddings } from './personAvatarEmbedding';
import { ensureSceneClassifier } from './sceneClassification';
import { normalizeAiSettings, getExpectedEmbeddingVersion } from './aiSettingsMigration';
import { triggerAzureTrainIfNeeded } from './cloud/azureFaceProvider';
import type { FaceProviderContext } from './faceProvider';
import { sanitizeFaceDetections } from './faceBox';
import { decodePhotoForFacePipeline, type DecodedImage } from './imageDecode';
import { getPerformanceLimits } from './hardwareProfile';
import { analysisStoreSemaphore, applySemaphoreLimits, captionSemaphore } from '../semaphore';
import { resetDhashWorkerPool } from '../dhashWorkerRunner';
import { runPool } from '../workPool';
import { yieldEventLoop } from '../asyncUtils';
import { rebuildAiSummaryForPhoto } from './aiSummaryCompute';

const MAX_FILE_BYTES = 80 * 1024 * 1024;
/** Max photos whose compute results are held in memory before persisting. */
const ANALYZE_STORE_BATCH_SIZE = 50;

interface StepTimings {
  decodeMs: number;
  facesMs: number;
  sceneMs: number;
  captionsMs: number;
  storeMs: number;
  cropsMs: number;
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

  const editUpdatedAt = getEditUpdatedAt(photoId);
  if (editUpdatedAt !== undefined && editUpdatedAt > entry.analyzedAt) return true;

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
  decoded?: DecodedImage;
}

interface StoreContext {
  ai: ReturnType<typeof normalizeAiSettings>;
  settings: Settings;
  embeddingVersion: number;
  retagKnownPeople: boolean;
  confirmedPersonIds: Set<string>;
  analysisStore: ReturnType<typeof getAnalysisStore>;
  facesStore: ReturnType<typeof getFacesStore>;
  peopleStore: ReturnType<typeof getPeopleStore>;
  referenceFaces: FaceRecord[];
  matchProfilesCacheKey: string;
  matchProfilesCache: ReturnType<typeof buildPersonProfiles>;
  result: AnalyzeResult;
  errorSamples: string[];
  stepCounts: Record<string, number>;
}

async function storePhotoResult(
  computed: PhotoComputeResult,
  ctx: StoreContext,
): Promise<void> {
  const { photo, detected, sceneTags, llmCaption, llmTags, step, error, timings, decoded } = computed;
  const {
    ai,
    settings,
    embeddingVersion,
    retagKnownPeople,
    confirmedPersonIds,
    analysisStore,
    facesStore,
    peopleStore,
    result,
    errorSamples,
    stepCounts,
  } = ctx;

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
    if (ai.debugAnalysisTiming) logStepTimings(photo, timings);
    return;
  }

  try {
    await analysisStoreSemaphore.acquire(async () => {
      const storeStart = Date.now();
      const queryEmbeddingLength = detected.find((d) => d.embedding.length > 0)?.embedding.length;
      let matchProfiles: ReturnType<typeof buildPersonProfiles> = [];
      if (ai.faceAutoAssignEnabled && ai.faceTier !== 'cloud') {
        const cacheKey = `${embeddingVersion}:${queryEmbeddingLength ?? 'none'}`;
        if (cacheKey !== ctx.matchProfilesCacheKey) {
          ctx.matchProfilesCache = buildAutoAssignProfiles(peopleStore, {
            forEmbeddingVersion: embeddingVersion,
            queryEmbeddingLength,
            referenceFaces: ctx.referenceFaces,
          });
          ctx.matchProfilesCacheKey = cacheKey;
        }
        matchProfiles = ctx.matchProfilesCache;
      }

      const dedupedDetected = sanitizeFaceDetections(detected);
      const faceRecords = facesStore.replaceForPhoto(
        photo.id,
        dedupedDetected.map((d) => {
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
        { preservePriorAssignments: !retagKnownPeople, skipSummaryRebuild: true },
      );

      const hadReferenceForPhoto = ctx.referenceFaces.some((f) => f.photoId === photo.id);
      ctx.referenceFaces = ctx.referenceFaces.filter((f) => f.photoId !== photo.id);
      let addedReferenceFace = false;
      for (const face of faceRecords) {
        if (face.personId && confirmedPersonIds.has(face.personId)) {
          ctx.referenceFaces.push(face);
          addedReferenceFace = true;
        }
      }
      if (hadReferenceForPhoto || addedReferenceFace) {
        ctx.matchProfilesCacheKey = '';
      }

      const suggestedFromScene = buildSuggestedTags(sceneTags, ai.minSceneTagConfidence);
      const suggestedTags = [...new Set([...suggestedFromScene, ...llmTags])];

      analysisStore.upsert(
        {
          photoId: photo.id,
          sceneTags,
          suggestedTags,
          faceIds: faceRecords.map((f) => f.id),
          analyzedAt: Date.now(),
          sourceMtimeMs: photo.mtimeMs,
          ...(llmCaption ? { ollamaCaption: llmCaption } : {}),
          status: 'done',
        },
        { skipSummaryRebuild: true },
      );
      rebuildAiSummaryForPhoto(photo.id);

      timings.storeMs = Date.now() - storeStart;

      try {
        const cropsStart = Date.now();
        if (decoded) {
          await Promise.all(
            faceRecords.map((face) => getFaceCropFromDecoded(face.id, decoded, face.box)),
          );
        } else {
          const location = settings.locations.find((l) => l.id === photo.locationId);
          const diskPath = await resolvePhotoDiskPath(photo, location);
          const sourcePath = resolveEffectivePhotoPath(photo.id, diskPath);
          await Promise.all(
            faceRecords.map((face) => getFaceCrop(face.id, sourcePath, face.box, photo.id)),
          );
        }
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

  if (ai.debugAnalysisTiming) logStepTimings(photo, timings);
}

async function computePhotoAnalysis(
  photo: PhotoRecord,
  index: number,
  ai: ReturnType<typeof normalizeAiSettings>,
  useCaptions: boolean,
  providerCtx: FaceProviderContext | undefined,
  facesOnly = false,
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
    const sourcePath = resolveEffectivePhotoPath(photo.id, photo.path);
    const decodeStart = Date.now();
    const decoded = await decodePhotoForFacePipeline(sourcePath, photo.id);
    timings.decodeMs = Date.now() - decodeStart;
    if (!decoded) throw new Error('Cannot decode image');

    step = 'faces';
    const facesStart = Date.now();
    const sceneStart = Date.now();
    const captionsStart = Date.now();

    const facesPromise = detectFaces(sourcePath, photo.id, ai, providerCtx, decoded).then((r) => {
      timings.facesMs = Date.now() - facesStart;
      return r;
    });
    const scenePromise = facesOnly
      ? Promise.resolve([] as SceneTagScore[])
      : classifySceneFromDecoded(decoded, ai.minSceneTagConfidence).then((r) => {
          timings.sceneMs = Date.now() - sceneStart;
          return r;
        });
    const captionPromise =
      useCaptions && !facesOnly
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
      decoded,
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

  const photoIdSet =
    options.photoIds && options.photoIds.length > 0 ? new Set(options.photoIds) : null;

  const candidates = photos.filter((p) => {
    if (p.kind !== 'photo') return false;
    if (p.size > MAX_FILE_BYTES) return false;
    if (photoIdSet && !photoIdSet.has(p.id)) return false;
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

  if (ai.faceTier !== 'cloud') {
    await syncAllPersonAvatarEmbeddings(ai);
  }

  const useCaptions = shouldUseCaptions(ai, options);
  if (useCaptions) {
    console.info('[analyze] Captions enabled — remote LLM will run in parallel with face/scene detection');
  }
  const retagKnownPeople = options.force === true && ai.faceAutoAssignEnabled === true;
  const confirmedPeople = peopleStore.getAll().filter((p) => !p.isPlaceholder);
  const confirmedPersonIds = new Set(confirmedPeople.map((p) => p.id));
  const storeCtx: StoreContext = {
    ai,
    settings,
    embeddingVersion,
    retagKnownPeople,
    confirmedPersonIds,
    analysisStore,
    facesStore,
    peopleStore,
    referenceFaces: facesStore
      .getAll()
      .filter((f) => f.personId && confirmedPersonIds.has(f.personId)),
    matchProfilesCacheKey: '',
    matchProfilesCache: [],
    result,
    errorSamples: [],
    stepCounts: {},
  };

  let completedCount = 0;

  for (let offset = 0; offset < candidates.length; offset += ANALYZE_STORE_BATCH_SIZE) {
    if (isCancelled()) break;

    const chunk = candidates.slice(offset, offset + ANALYZE_STORE_BATCH_SIZE);
    const chunkResults = await runPool(
      chunk,
      limits.analyzePhotoConcurrency,
      async (photo, chunkIndex) => {
        const index = offset + chunkIndex;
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

        return computePhotoAnalysis(photo, index, ai, useCaptions, providerCtx, options.facesOnly === true);
      },
      { isCancelled },
    );

    chunkResults.sort((a, b) => a.index - b.index);

    for (const computed of chunkResults) {
      if (isCancelled()) break;

      await storePhotoResult(computed, storeCtx);

      completedCount++;
      onProgress({
        phase: 'photo-done',
        done: completedCount,
        total: candidates.length,
        photoId: computed.photo.id,
        label: computed.photo.name,
      });
      await yieldEventLoop();
    }

    await flushAiStores();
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
    { photoIds: analyzed.map((p) => p.id), force: true, useCaptions: false, facesOnly: true },
    onProgress,
    isCancelled,
    providerCtx,
  );
}
