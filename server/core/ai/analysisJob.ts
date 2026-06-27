import type {
  AiProgress,
  AnalysisSteps,
  AnalyzeOptions,
  AnalyzeResult,
  FaceRecord,
  PhotoRecord,
  SceneTagScore,
} from '../../../src/shared/types';
import type { Settings } from '../../../src/shared/types';
import { resolveAnalysisSteps } from '../../../src/shared/analysisSteps';
import { shouldReportItemProgress } from '../../../src/shared/progressReporting';
import {
  DETECTION_ONLY_EMBEDDING_VERSION,
  DEFAULT_CLUSTER_THRESHOLD,
} from '../../../src/shared/types';
import { detectFaces, embedExistingFaces, ensureFaceModels, type DetectedFace } from './faceAnalysis';
import { classifySceneFromDecoded } from './sceneClassification';
import { describePhotoWithCaptionFromDecoded } from './visionCaption';
import { getAnalysisStore, buildSuggestedTags, mergeNsfwSuggestedTag } from './analysisStore';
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
import { regenerateAllPersonAvatars } from './personAvatar';
import { ensureSceneClassifier } from './sceneClassification';
import { normalizeAiSettings, getExpectedEmbeddingVersion } from './aiSettingsMigration';
import { triggerAzureTrainIfNeeded } from './cloud/azureFaceProvider';
import type { FaceProviderContext } from './faceProvider';
import { sanitizeFaceDetections } from './faceBox';
import { decodePhotoForFacePipeline, resolveDecodeInput, type DecodedImage } from './imageDecode';
import { opportunisticDhashFromResolvedInput } from '../photoContentHash';
import type { HashStore } from '../hashStore';
import { getPerformanceLimits, getResourceSnapshot, memoryPressureScale } from './hardwareProfile';
import { analysisStoreSemaphore, applySemaphoreLimits, captionSemaphore } from '../semaphore';
import { resetDhashWorkerPool } from '../dhashWorkerRunner';
import { runOrderedPipeline } from '../../../src/shared/orderedPipeline';
import { sortPhotosForAnalyzeNewestFirst } from '../library/photoRowCodec';
import { yieldEventLoop } from '../asyncUtils';
import { rebuildAiSummaryForPhoto } from './aiSummaryCompute';
import { detectNsfwFromDecoded, ensureDedicatedNsfwModel, type NsfwDetectionResult } from './nsfwDetection';
import { checkCaptionLlmStatus } from './remoteLlmClient';
import { isNsfwModelPresent } from './nsfwModelDownload';
import { createThrottledDownloadProgress } from '../progressReporting';
import { isFaceAnalyzableMedia, analysisStepsForMedia } from './analysisMedia';
import {
  decodeVideoFramesForFacePipeline,
  mergeDetectedFacesAcrossFrames,
  type DetectedFaceWithSource,
} from './videoFrameDecode';

const MAX_FILE_BYTES = 80 * 1024 * 1024;
/** Flush AI stores every N stored photos to bound memory. */
const ANALYZE_FLUSH_BATCH_SIZE = 20;

/** Parallel photo analysis with face + scene + NSFW ONNX stacks can crash native runtimes on Windows. */
export function effectiveAnalyzeConcurrency(
  steps: AnalysisSteps,
  ai: ReturnType<typeof normalizeAiSettings>,
  requested: number,
  resourceSnap?: ReturnType<typeof getResourceSnapshot>,
): number {
  const heavyNative =
    (steps.faceDetection || steps.faceEmbeddings) && steps.sceneTags && ai.nsfwCheckEnabled;
  if (heavyNative) return 1;

  if (
    ai.faceAutoAssignEnabled &&
    ai.faceTier !== 'cloud' &&
    (steps.faceDetection || steps.faceEmbeddings)
  ) {
    const snap = resourceSnap ?? getResourceSnapshot();
    const memScale = memoryPressureScale(snap.freeRamGb, snap.totalRamGb);
    if (memScale < 1) {
      return Math.min(requested, 2);
    }
  }

  return requested;
}

/** Update live reference gallery after storing a photo — feeds inline auto-assign for later photos. */
export function mergeReferenceFacesAfterPhotoStore(
  referenceFaces: FaceRecord[],
  photoId: string,
  storedFaces: FaceRecord[],
  confirmedPersonIds: ReadonlySet<string>,
): { referenceFaces: FaceRecord[]; profilesCacheInvalidated: boolean } {
  const hadReferenceForPhoto = referenceFaces.some((f) => f.photoId === photoId);
  const next = referenceFaces.filter((f) => f.photoId !== photoId);
  let addedReferenceFace = false;
  for (const face of storedFaces) {
    if (face.personId && confirmedPersonIds.has(face.personId)) {
      next.push(face);
      addedReferenceFace = true;
    }
  }
  return {
    referenceFaces: next,
    profilesCacheInvalidated: hadReferenceForPhoto || addedReferenceFace,
  };
}

interface StepTimings {
  decodeMs: number;
  facesMs: number;
  sceneMs: number;
  captionsMs: number;
  nsfwMs: number;
  storeMs: number;
  cropsMs: number;
}


function photoNeedsAnalysis(
  photo: PhotoRecord,
  mtimeMs: number,
  force: boolean | undefined,
  steps: AnalysisSteps,
  expectedEmbeddingVersion: number,
  analysisStore: ReturnType<typeof getAnalysisStore>,
  facesStore: ReturnType<typeof getFacesStore>,
): boolean {
  const mediaSteps = analysisStepsForMedia(photo, steps);
  if (force === true) return true;
  if (analysisStore.needsAnalysis(photo.id, mtimeMs, false)) return true;

  const entry = analysisStore.get(photo.id);
  if (entry?.status !== 'done') return false;

  const editUpdatedAt = getEditUpdatedAt(photo.id);
  if (editUpdatedAt !== undefined && editUpdatedAt > entry.analyzedAt) return true;

  if (!mediaSteps.faceEmbeddings) return false;

  const faces = facesStore.getByPhoto(photo.id);
  if (faces.length === 0) return false;

  return faces.some(
    (face) =>
      face.embedding.length === 0 || (face.embeddingVersion ?? 0) !== expectedEmbeddingVersion,
  );
}

function logStepTimings(photo: PhotoRecord, timings: StepTimings): void {
  console.info(
    `[analyze] ${photo.name}: decode=${timings.decodeMs}ms faces=${timings.facesMs}ms scene=${timings.sceneMs}ms captions=${timings.captionsMs}ms nsfw=${timings.nsfwMs}ms store=${timings.storeMs}ms crops=${timings.cropsMs}ms`,
  );
}

interface PhotoComputeResult {
  photo: PhotoRecord;
  index: number;
  mediaSteps: AnalysisSteps;
  detected: DetectedFaceWithSource[];
  sceneTags: SceneTagScore[];
  llmCaption?: string;
  llmTags: string[];
  nsfwResult?: NsfwDetectionResult;
  step: string;
  error?: string;
  timings: StepTimings;
  decoded?: DecodedImage;
}

interface StoreContext {
  ai: ReturnType<typeof normalizeAiSettings>;
  settings: Settings;
  steps: AnalysisSteps;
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
  const { photo, detected, sceneTags, llmCaption, llmTags, nsfwResult, step, error, timings, decoded, mediaSteps } =
    computed;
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
      const priorEntry = analysisStore.get(photo.id);
      const queryEmbeddingLength = detected.find((d) => d.embedding.length > 0)?.embedding.length;
      let matchProfiles: ReturnType<typeof buildPersonProfiles> = [];
      if (mediaSteps.faceEmbeddings && ai.faceAutoAssignEnabled && ai.faceTier !== 'cloud') {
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

      const dedupedDetected = sanitizeFaceDetections(detected) as DetectedFaceWithSource[];
      const priorFaceIds = facesStore.getByPhoto(photo.id).map((f) => f.id);
      let faceRecords: FaceRecord[];
      if (mediaSteps.faceDetection) {
        faceRecords = facesStore.replaceForPhoto(
          photo.id,
          dedupedDetected.map((d) => {
            let personId = d.personId;
            if (mediaSteps.faceEmbeddings && ai.faceAutoAssignEnabled && ai.faceTier !== 'cloud' && d.embedding.length > 0) {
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
              embedding: mediaSteps.faceEmbeddings ? d.embedding : [],
              confidence: d.confidence,
              embeddingVersion: mediaSteps.faceEmbeddings ? d.embeddingVersion : DETECTION_ONLY_EMBEDDING_VERSION,
              ...(d.externalFaceId ? { externalFaceId: d.externalFaceId } : {}),
              ...(d.externalProvider ? { externalProvider: d.externalProvider } : {}),
              ...(personId ? { personId } : {}),
            };
          }),
          { preservePriorAssignments: !retagKnownPeople, skipSummaryRebuild: true },
        );
      } else if (mediaSteps.faceEmbeddings && dedupedDetected.length > 0) {
        const existing = facesStore.getByPhoto(photo.id);
        for (let i = 0; i < dedupedDetected.length && i < existing.length; i++) {
          const d = dedupedDetected[i];
          let personId = d.personId ?? existing[i].personId;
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
          facesStore.updateFace(existing[i].id, {
            embedding: d.embedding,
            embeddingVersion: d.embeddingVersion,
            confidence: d.confidence,
          });
          if (personId && personId !== existing[i].personId) {
            facesStore.assignPerson(existing[i].id, personId);
          }
        }
        faceRecords = facesStore.getByPhoto(photo.id);
      } else {
        faceRecords = facesStore.getByPhoto(photo.id);
      }

      const referenceUpdate = mergeReferenceFacesAfterPhotoStore(
        ctx.referenceFaces,
        photo.id,
        faceRecords,
        confirmedPersonIds,
      );
      ctx.referenceFaces = referenceUpdate.referenceFaces;
      if (referenceUpdate.profilesCacheInvalidated) {
        ctx.matchProfilesCacheKey = '';
      }

      const effectiveSceneTags = mediaSteps.sceneTags ? sceneTags : (priorEntry?.sceneTags ?? []);
      const effectiveCaption = mediaSteps.captions ? llmCaption : priorEntry?.ollamaCaption;
      const effectiveLlmTags = mediaSteps.captions ? llmTags : [];
      const nsfwDismissed = priorEntry?.nsfwDismissed === true;
      const effectiveIsNsfw = nsfwDismissed
        ? false
        : (nsfwResult?.isNsfw ?? priorEntry?.isNsfw);
      const suggestedFromScene = buildSuggestedTags(effectiveSceneTags, ai.minSceneTagConfidence);
      const suggestedTags = mergeNsfwSuggestedTag(
        [...new Set([...suggestedFromScene, ...effectiveLlmTags])],
        effectiveIsNsfw,
        nsfwDismissed,
      );

      analysisStore.upsert(
        {
          photoId: photo.id,
          sceneTags: effectiveSceneTags,
          suggestedTags,
          faceIds: faceRecords.map((f) => f.id),
          analyzedAt: Date.now(),
          sourceMtimeMs: photo.mtimeMs,
          ...(effectiveCaption ? { ollamaCaption: effectiveCaption } : {}),
          ...(nsfwDismissed
            ? { isNsfw: false, nsfwDismissed: true }
            : nsfwResult
              ? {
                  isNsfw: nsfwResult.isNsfw,
                  nsfwScore: nsfwResult.score,
                  nsfwMethod: nsfwResult.method,
                }
              : priorEntry?.isNsfw !== undefined
                ? {
                    isNsfw: priorEntry.isNsfw,
                    nsfwScore: priorEntry.nsfwScore,
                    nsfwMethod: priorEntry.nsfwMethod,
                  }
                : {}),
          status: 'done',
        },
        { skipSummaryRebuild: true },
      );
      rebuildAiSummaryForPhoto(photo.id);

      if (mediaSteps.faceDetection || mediaSteps.faceEmbeddings) {
        const { syncFaceClustersAfterPhotoUpdate } = await import('./faceClusterHooks');
        syncFaceClustersAfterPhotoUpdate(photo.id, priorFaceIds, faceRecords, settings);
      }

      timings.storeMs = Date.now() - storeStart;

      try {
        const cropsStart = Date.now();
        if (mediaSteps.faceDetection && faceRecords.length > 0) {
          const location = settings.locations.find((l) => l.id === photo.locationId);
          const diskPath = await resolvePhotoDiskPath(photo, location);
          const sourcePath = resolveEffectivePhotoPath(photo.id, diskPath);
          await Promise.all(
            faceRecords.map((face, i) => {
              const srcDecoded = dedupedDetected[i]?.sourceDecoded ?? decoded;
              if (srcDecoded) {
                return getFaceCropFromDecoded(face.id, srcDecoded, face.box, photo.id, photo.locationId);
              }
              return getFaceCrop(face.id, sourcePath, face.box, photo.id, photo.kind);
            }),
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
  steps: AnalysisSteps,
  providerCtx: FaceProviderContext | undefined,
  facesStore: ReturnType<typeof getFacesStore>,
  llmNsfwAvailable = false,
  hashStore?: HashStore,
): Promise<PhotoComputeResult> {
  const mediaSteps = analysisStepsForMedia(photo, steps);
  const timings: StepTimings = {
    decodeMs: 0,
    facesMs: 0,
    sceneMs: 0,
    captionsMs: 0,
    nsfwMs: 0,
    storeMs: 0,
    cropsMs: 0,
  };
  let step = 'decode';

  const runFaces = mediaSteps.faceDetection || mediaSteps.faceEmbeddings;

  try {
    const sourcePath = resolveEffectivePhotoPath(photo.id, photo.path);
    const runDecode =
      photo.kind === 'video'
        ? runFaces
        : runFaces || mediaSteps.sceneTags || mediaSteps.captions || ai.nsfwCheckEnabled;
    if (hashStore && photo.kind !== 'video' && photo.kind !== 'audio') {
      const { input } = await resolveDecodeInput(sourcePath, photo.id);
      await opportunisticDhashFromResolvedInput(
        hashStore,
        {
          photoId: photo.id,
          locationId: photo.locationId,
          size: photo.size,
          mtimeMs: photo.mtimeMs,
          kind: photo.kind,
        },
        input,
      );
    }
    const decodeStart = Date.now();
    let decoded: DecodedImage | null = null;
    let videoFrames: DecodedImage[] = [];
    if (photo.kind === 'video') {
      const mode = ai.videoFaceMode === 'multi_sample' ? 'multi_sample' : 'poster';
      const result = await decodeVideoFramesForFacePipeline(sourcePath, mode, photo.durationMs);
      decoded = result.primaryDecoded;
      videoFrames = result.allDecoded;
    } else if (runDecode) {
      decoded = await decodePhotoForFacePipeline(sourcePath, photo.id);
    }
    timings.decodeMs = Date.now() - decodeStart;
    if (runDecode && !decoded) {
      throw new Error(photo.kind === 'video' ? 'Cannot decode video frame' : 'Cannot decode image');
    }

    step = 'faces';
    const facesStart = Date.now();
    let detected: DetectedFaceWithSource[] = [];
    if (runFaces) {
      if (mediaSteps.faceDetection) {
        if (photo.kind === 'video') {
          const mode = ai.videoFaceMode === 'multi_sample' ? 'multi_sample' : 'poster';
          const perFrame: DetectedFaceWithSource[] = [];
          for (const frame of videoFrames) {
            const frameDetections = await detectFaces(sourcePath, photo.id, ai, providerCtx, frame, {
              embed: mediaSteps.faceEmbeddings,
            });
            for (const d of frameDetections) {
              perFrame.push({ ...d, sourceDecoded: frame });
            }
          }
          if (mode === 'multi_sample' && videoFrames.length > 1) {
            detected = mergeDetectedFacesAcrossFrames(
              perFrame,
              ai.faceClusterThreshold ?? DEFAULT_CLUSTER_THRESHOLD,
              mediaSteps.faceEmbeddings,
            );
          } else {
            detected = perFrame;
          }
        } else {
          detected = await detectFaces(sourcePath, photo.id, ai, providerCtx, decoded, {
            embed: mediaSteps.faceEmbeddings,
          });
        }
      } else {
        const existing = facesStore.getByPhoto(photo.id);
        detected =
          existing.length === 0
            ? []
            : await embedExistingFaces(sourcePath, photo.id, existing, ai, photo.kind);
      }
    }
    timings.facesMs = Date.now() - facesStart;

    step = 'scene';
    const sceneStart = Date.now();
    const captionsStart = Date.now();
    const nsfwStart = Date.now();

    const scenePromise = mediaSteps.sceneTags && decoded
      ? classifySceneFromDecoded(decoded, ai.minSceneTagConfidence).then((r) => {
          timings.sceneMs = Date.now() - sceneStart;
          return r;
        })
      : Promise.resolve([] as SceneTagScore[]);

    const captionPromise =
      mediaSteps.captions && decoded
        ? captionSemaphore.acquire(() => describePhotoWithCaptionFromDecoded(decoded, ai))
        : Promise.resolve(null);

    const nsfwPromise =
      ai.nsfwCheckEnabled && decoded && photo.kind !== 'video'
        ? (() => {
            const run = () =>
              detectNsfwFromDecoded(decoded, ai, { llmAvailable: llmNsfwAvailable });
            if (!isNsfwModelPresent() && llmNsfwAvailable && ai.captionProvider !== 'none') {
              return captionSemaphore.acquire(run).then((r) => {
                timings.nsfwMs = Date.now() - nsfwStart;
                return r;
              });
            }
            return run().then((r) => {
              timings.nsfwMs = Date.now() - nsfwStart;
              return r;
            });
          })()
        : Promise.resolve(null);

    const [sceneTags, captionResult, nsfwResult] = await Promise.all([
      scenePromise,
      captionPromise,
      nsfwPromise,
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
      mediaSteps,
      detected,
      sceneTags,
      llmCaption,
      llmTags,
      nsfwResult: nsfwResult ?? undefined,
      step,
      timings,
      decoded: decoded ?? undefined,
    };
  } catch (err) {
    return {
      photo,
      index,
      mediaSteps,
      detected: [],
      sceneTags: [],
      llmTags: [],
      step,
      error: String((err as Error)?.message ?? err),
      timings,
    };
  }
}

/** Order analyze candidates newest-first unless caller supplied explicit photoIds order. */
export function orderAnalyzeCandidates(
  candidates: PhotoRecord[],
  preserveCallerOrder: boolean,
): PhotoRecord[] {
  return preserveCallerOrder ? candidates : sortPhotosForAnalyzeNewestFirst(candidates);
}

export async function runAnalysisJob(
  photos: PhotoRecord[],
  settings: Settings,
  options: AnalyzeOptions,
  onProgress: (p: AiProgress) => void,
  isCancelled: () => boolean,
  providerCtx?: FaceProviderContext,
  hashStore?: HashStore,
): Promise<AnalyzeResult> {
  const ai = normalizeAiSettings(settings.ai);
  const steps = resolveAnalysisSteps(ai, options);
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
    if (!isFaceAnalyzableMedia(p, ai)) return false;
    if (p.size > MAX_FILE_BYTES) return false;
    if (photoIdSet && !photoIdSet.has(p.id)) return false;
    return photoNeedsAnalysis(
      p,
      p.mtimeMs,
      options.force,
      steps,
      embeddingVersion,
      analysisStore,
      facesStore,
    );
  });

  const orderedCandidates = orderAnalyzeCandidates(
    candidates,
    photoIdSet !== null && options.photoIds !== undefined && options.photoIds.length > 0,
  );

  const result: AnalyzeResult = { analyzed: 0, skipped: photos.length - orderedCandidates.length, failed: 0 };

  if (orderedCandidates.length === 0) {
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

  onProgress({ phase: 'loading-models', done: 0, total: orderedCandidates.length, label: 'Loading AI models' });
  if (isCancelled()) {
    onProgress({ phase: 'done', done: 0, total: orderedCandidates.length, label: 'Cancelled' });
    return result;
  }

  try {
    const reportModelLoad = createThrottledDownloadProgress((label, done, total) => {
      onProgress({
        phase: 'loading-models',
        done,
        total: Math.max(total, 1),
        label,
      });
    });
    const faceLoadPromise =
      steps.faceDetection || steps.faceEmbeddings
        ? ensureFaceModels(
            (label, done, total) => reportModelLoad(label, done, total),
            ai,
            providerCtx,
            { embed: steps.faceEmbeddings },
          )
        : Promise.resolve();

    const needsSceneClassifier =
      steps.sceneTags || (ai.nsfwCheckEnabled && !isNsfwModelPresent());
    if (needsSceneClassifier) {
      await ensureSceneClassifier();
    }
    await faceLoadPromise;
    // Dedicated NSFW sets env.allowRemoteModels=false; load after CLIP can download.
    if (ai.nsfwCheckEnabled && isNsfwModelPresent()) {
      await ensureDedicatedNsfwModel();
    }
  } catch (err) {
    const message = String((err as Error)?.message ?? err);
    onProgress({ phase: 'done', done: 0, total: orderedCandidates.length, label: `Failed: ${message}` });
    throw new Error(`AI model loading failed: ${message}`);
  }
  if (isCancelled()) {
    onProgress({ phase: 'done', done: 0, total: orderedCandidates.length, label: 'Cancelled' });
    return result;
  }

  if (ai.faceTier !== 'cloud' && steps.faceEmbeddings) {
    await syncAllPersonAvatarEmbeddings(ai);
    await regenerateAllPersonAvatars();
  }

  if (steps.captions) {
    console.info('[analyze] Captions enabled — remote LLM will run in parallel with face/scene detection');
  }

  let llmNsfwAvailable = false;
  if (steps.sceneTags && ai.nsfwCheckEnabled && !isNsfwModelPresent() && ai.captionProvider !== 'none') {
    try {
      const captionStatus = await checkCaptionLlmStatus(ai);
      llmNsfwAvailable = captionStatus.available;
    } catch {
      llmNsfwAvailable = false;
    }
  }
  const retagKnownPeople = options.force === true && ai.faceAutoAssignEnabled === true;
  const confirmedPeople = peopleStore.getAll().filter((p) => !p.isPlaceholder);
  const confirmedPersonIds = new Set(confirmedPeople.map((p) => p.id));
  const storeCtx: StoreContext = {
    ai,
    settings,
    steps,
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
  let reportedDone = 0;
  let storesSinceFlush = 0;
  const flushEvery =
    ai.faceAutoAssignEnabled && steps.faceEmbeddings && ai.faceTier !== 'cloud'
      ? 1
      : ANALYZE_FLUSH_BATCH_SIZE;

  const analyzeConcurrency = effectiveAnalyzeConcurrency(steps, ai, limits.analyzePhotoConcurrency);

  await runOrderedPipeline(
    orderedCandidates,
    analyzeConcurrency,
    async (photo, index) => {
      if (isCancelled()) {
        return {
          photo,
          index,
          mediaSteps: analysisStepsForMedia(photo, steps),
          detected: [],
          sceneTags: [],
          llmTags: [],
          step: 'cancelled',
          timings: {
            decodeMs: 0,
            facesMs: 0,
            sceneMs: 0,
            captionsMs: 0,
            nsfwMs: 0,
            storeMs: 0,
            cropsMs: 0,
          },
        } satisfies PhotoComputeResult;
      }

      reportedDone = Math.max(reportedDone, index + 1);
      if (shouldReportItemProgress(reportedDone, orderedCandidates.length, 10)) {
        onProgress({
          phase: 'analyzing',
          done: Math.max(completedCount, reportedDone),
          total: orderedCandidates.length,
          label: `Analyzing ${photo.name}`,
          photoId: photo.id,
        });
      }

      return computePhotoAnalysis(
        photo,
        index,
        ai,
        steps,
        providerCtx,
        facesStore,
        llmNsfwAvailable,
        hashStore,
      );
    },
    async (computed) => {
      if (isCancelled()) return;

      await storePhotoResult(computed, storeCtx);

      completedCount++;
      reportedDone = Math.max(reportedDone, completedCount);
      onProgress({
        phase: 'photo-done',
        done: reportedDone,
        total: orderedCandidates.length,
        photoId: computed.photo.id,
        label: computed.photo.name,
      });

      storesSinceFlush++;
      if (storesSinceFlush >= flushEvery) {
        await flushAiStores();
        storesSinceFlush = 0;
      }
      await yieldEventLoop();
    },
    { isCancelled },
  );

  if (storesSinceFlush > 0) {
    await flushAiStores();
  }

  if (steps.faceEmbeddings && ai.faceTier === 'cloud' && ai.cloudFaceProvider === 'azure-face') {
    try {
      await triggerAzureTrainIfNeeded(ai);
    } catch {
      /* training is best-effort */
    }
  }

  await flushAiStores();
  if (hashStore) hashStore.flush();

  onProgress({
    phase: 'done',
    done: orderedCandidates.length,
    total: orderedCandidates.length,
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
  const ai = normalizeAiSettings(settings.ai);
  const analysisStore = getAnalysisStore();
  const analyzed = photos.filter(
    (p) =>
      isFaceAnalyzableMedia(p, ai) &&
      p.size <= MAX_FILE_BYTES &&
      analysisStore.get(p.id)?.status === 'done',
  );

  return runAnalysisJob(
    photos,
    settings,
    {
      photoIds: analyzed.map((p) => p.id),
      force: true,
      steps: { faceDetection: false, faceEmbeddings: true, sceneTags: false, captions: false },
    },
    onProgress,
    isCancelled,
    providerCtx,
  );
}
