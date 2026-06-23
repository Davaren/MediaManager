import type {
  AcceptTagsPayload,
  AcceptTagsBatchPayload,
  AcceptTagsBatchResult,
  AnalyzeOptions,
  AnalyzeResult,
  AiProgress,
  AiSyncResult,
  FaceAssignPatch,
  FaceAssignBatchPayload,
  PersonUpdatePatch,
  FaceBox,
  FaceRecord,
  PhotoAnalysisDetail,
  PhotoMetadata,
  PhotoSummary,
  Person,
  PersonWithStats,
  PersonDetail,
  UnifiedReviewQueue,
  ReviewPreviewOptions,
  ReviewQueueStats,
  ReviewQueueReadyEvent,
  ReviewDeltaEvent,
  ClusterProgress,
  ClusterProgressEvent,
  FaceReviewItem,
  TagReviewGroup,
  ExcludeFacesFromReviewPayload,
  ExcludeFacesFromReviewResult,
  SkipFacesFromReviewPayload,
  SkipFacesFromReviewResult,
  DeleteFacesBatchPayload,
  DeleteFacesBatchResult,
  IncludeFacesInReviewPayload,
  IncludeFacesInReviewResult,
  PersonMatchCandidate,
  DismissTagsBatchPayload,
  DismissTagsBatchResult,
  ClearNsfwFlagPayload,
  ClearPlaceholdersResult,
  AutoAssignPassOptions,
  AutoAssignPassPreview,
  AutoAssignPassResult,
  AutoAssignProgress,
  PersonExportResult,
  PhotosExportResult,
} from '../../../src/shared/types';
import { DEFAULT_AI_SETTINGS, CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
import { normalizeAiSettings, getExpectedEmbeddingVersion } from '../ai/aiSettingsMigration';
import { listEditedPhotoIds, resolveEffectivePhotoPath } from '../edits';
import { resolvePhotoDiskPath } from '../backups/resolve';
import {
  clearNsfwFlagOnAnalysis,
  photoHasNsfwState,
  resetNsfwOnAnalysis,
  getAnalysisStore,
  NSFW_SUGGESTED_TAG,
  photoHasActiveNsfwFlag,
} from '../ai/analysisStore';
import { useSqliteAnalysis } from '../library/storePlan';
import { resetAllNsfwFlagsInLibrary } from '../library/queryIndex';
import { getFacesStore, batchGetFacesForReview, reviewFacesLoadOptions } from '../ai/facesStore';
import type { ReviewFacesLoadOptions } from '../ai/reviewFacesLoad';
import { isFaceEligibleForReview } from '../ai/faceReviewEligibility';
import { collectAutoAssignMatches } from '../ai/autoAssignPass';
import { getPeopleStore, countPlaceholders } from '../ai/peopleStore';
import { enrichSummary } from '../ai/queryFilter';
import { getPhotoIdsChangedSince, getAiRevision } from '../ai/aiRevision';
import {
  assignPlaceholderPersonsForUnknownClusters,
  buildAutoAssignProfiles,
  buildPersonProfiles,
  buildTopMatches,
  getAutoAssignMatchOptionsFromSettings,
  getMatchOptionsFromSettings,
  getClusterThresholdFromSettings,
  matchKnownPersonForAutoAssign,
  type MatchOptions,
  type PersonProfile,
} from '../ai/personMatching';
import {
  patchReviewItemsAfterAssignment,
  recomputeReviewStats,
  updatePersonProfiles,
  type PatchReviewResult,
} from '../ai/reviewQueueIncremental';
import { runReviewQueueFacesBuild } from '../ai/reviewQueueWorkerRunner';
import { deleteFaceCrop } from '../ai/faceCrop';
import {
  copyPersonAvatar,
  deletePersonAvatar,
  generatePersonAvatar,
  hasPersonAvatar,
  persistPersonAvatarFromRepresentativeFace,
} from '../ai/personAvatar';
import { isValidAvatarCropBox } from '../../../src/shared/avatarCrop';
import { copyAvatarEmbeddingFromFace } from '../ai/personAvatarEmbedding';
import { embedFaceRegion } from '../ai/faceAnalysis';
import { normalizeFaceBox, MIN_FACE_BOX_SIZE } from '../ai/faceBox';
import { checkCaptionProviderStatus } from '../ai/visionCaption';
import {
  checkChatProviderStatus,
  synthesizeTts,
  createVoiceRealtimeSession,
} from '../ai/providers/registry';
import { buildAiCapabilityStatus } from '../ai/capabilityStatus';
import { listOllamaInstalledModels } from '../ai/remoteLlmClient';
import {
  getGenerationJobPreview,
  getGenerationJobStatus,
  startGenerationJob,
} from '../ai/generationJobs';
import { getAiProfileRecommendation } from '../ai/hardwareProfile';
import {
  checkCloudFaceStatus,
  getModelInstallStatus,
  type FaceProviderContext,
} from '../ai/faceProvider';
import { downloadAuraFaceModels } from '../ai/auraFaceDownload';
import { downloadNsfwModels } from '../ai/nsfwModelDownload';
import { downloadEmbeddedChatModel } from '../ai/embeddedLlm/download';
import { toSummary } from '../photosQuery';
import { exportPersonToFolder } from '../export/personExport';
import { exportPhotosToFolder } from '../export/photosExport';
import type { MediaManagerDeps } from './deps';
import type { ScanService } from './ScanService';
import { AnalysisOrchestrator } from './AnalysisOrchestrator';

export class AiService {
  private analysisOrchestrator: AnalysisOrchestrator;
  private aiAnalysisCancelled = false;
  private aiAnalysisChain: Promise<unknown> = Promise.resolve();
  /** Bumped on cancel and each new analysis so stale in-flight jobs cannot emit progress. */
  private analysisRunId = 0;
  private faceReviewCache: UnifiedReviewQueue | null = null;
  private faceReviewCacheKey: string | null = null;
  private faceReviewBuildPromise: Promise<UnifiedReviewQueue> | null = null;
  private faceReviewBuildCacheKey: string | null = null;
  private reviewBuildGeneration = 0;
  private faceReviewPartialCache = new Map<string, FaceReviewItem>();
  private faceReviewBuildProgress: ClusterProgress | null = null;
  private faceIndexedCache = new Map<string, boolean>();
  private photoIndexedCache = new Map<string, boolean>();
  private cachedPersonProfiles: PersonProfile[] | null = null;
  private reviewRebuildDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private tagReviewCache: { key: string; groups: TagReviewGroup[] } | null = null;

  constructor(
    private deps: MediaManagerDeps,
    private scan: ScanService,
  ) {
    this.analysisOrchestrator = new AnalysisOrchestrator(deps, scan);
  }

  getCaptionProviderStatus() {
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    return checkCaptionProviderStatus(ai);
  }

  getAgentProviderStatus(options?: import('../ai/providers/registry').ChatProviderStatusOptions) {
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    return checkChatProviderStatus(ai, options);
  }

  getAiCapabilityStatus(options?: import('../ai/providers/registry').ChatProviderStatusOptions) {
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    return buildAiCapabilityStatus(ai, options);
  }

  getOllamaModels(baseUrl?: string) {
    return listOllamaInstalledModels(baseUrl);
  }

  async synthesizeAssistantTts(text: string) {
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    const audio = await synthesizeTts(text, ai);
    if (!audio) throw new Error('Text-to-speech failed');
    return { audioBase64: audio.toString('base64'), mimeType: 'audio/mpeg' };
  }

  async createAssistantVoiceSession(
    sessionConfig: import('../../../src/shared/types').XaiVoiceSessionConfig,
  ) {
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    return createVoiceRealtimeSession(ai, sessionConfig);
  }

  startGeneration(
    request: import('../../../src/shared/types').StartGenerationRequest,
    getPhotoFilePath: (id: string) => string | null,
    referenceDeps?: import('../generationReferenceResolve').GenerationReferenceJobDeps,
  ) {
    return startGenerationJob(request, this.deps.settings.get().ai, getPhotoFilePath, referenceDeps);
  }

  getGenerationStatus(jobId: string) {
    const status = getGenerationJobStatus(jobId);
    if (!status) throw new Error('Generation job not found');
    return status;
  }

  async getGenerationPreview(jobId: string) {
    const preview = await getGenerationJobPreview(jobId);
    if (!preview) throw new Error('Preview not available');
    return preview;
  }

  getHardwareProfile() {
    return getAiProfileRecommendation(this.deps.settings.get().ai);
  }

  getModelInstallStatus() {
    return getModelInstallStatus(normalizeAiSettings(this.deps.settings.get().ai));
  }

  getCloudFaceStatus() {
    return checkCloudFaceStatus(normalizeAiSettings(this.deps.settings.get().ai));
  }

  async downloadEnhancedModels(): Promise<{ ok: boolean; error?: string }> {
    try {
      await downloadAuraFaceModels((label, done, total) => {
        this.deps.emit('ai:progress', {
          phase: 'loading-models',
          done,
          total: Math.max(total, 1),
          label,
        });
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String((err as Error)?.message ?? err) };
    }
  }

  async downloadNsfwModel(): Promise<{ ok: boolean; error?: string }> {
    try {
      await downloadNsfwModels((label, done, total) => {
        this.deps.emit('ai:progress', {
          phase: 'loading-models',
          done,
          total: Math.max(total, 1),
          label,
        });
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String((err as Error)?.message ?? err) };
    }
  }

  async downloadEmbeddedChatModel(isMobile = false): Promise<{ ok: boolean; error?: string }> {
    try {
      await downloadEmbeddedChatModel(isMobile, (label, done, total) => {
        this.deps.emit('ai:progress', {
          phase: 'loading-models',
          done,
          total: Math.max(total, 1),
          label,
        });
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String((err as Error)?.message ?? err) };
    }
  }

  private faceProviderContext(): FaceProviderContext {
    return {
      persistSettings: async (patch) => {
        this.scan.updateAiSettings(patch);
      },
    };
  }

  private emitAnalysisProgress(runId: number, progress: AiProgress): void {
    if (runId === this.analysisRunId) {
      this.deps.emit('ai:progress', progress);
    }
  }

  async startAnalysis(options: AnalyzeOptions = {}): Promise<AnalyzeResult> {
    this.tagReviewCache = null;
    this.analysisOrchestrator.cancel();
    const providerCtx = this.faceProviderContext();
    const runId = ++this.analysisRunId;
    this.aiAnalysisCancelled = false;
    const onProgress = (p: AiProgress) => this.emitAnalysisProgress(runId, p);
    const analysisResult = await this.analysisOrchestrator.start(options, onProgress, providerCtx);
    if (!this.aiAnalysisCancelled && analysisResult.analyzed > 0) {
      const ai = normalizeAiSettings(this.deps.settings.get().ai);
      if (
        analysisResult.analyzed >= 10 &&
        ai.faceAutoAssignEnabled &&
        ai.faceTier !== 'cloud'
      ) {
        try {
          await this.runPostAnalysisAutoAssignSweep();
        } catch {
          /* best-effort accuracy pass */
        }
      }

      const targeted =
        options.photoIds !== undefined &&
        options.photoIds.length > 0 &&
        options.photoIds.length <= 12;
      if (targeted) {
        this.scheduleDebouncedReviewQueueRebuild(2500);
      } else {
        this.scheduleReviewQueueRebuild();
      }
      this.schedulePostAnalysisClustering();
    }
    this.deps.emit('photos:changed', null);
    return analysisResult;
  }

  cancelAnalysis(): void {
    this.aiAnalysisCancelled = true;
    this.analysisOrchestrator.cancel();
    this.aiAnalysisChain = Promise.resolve();
    this.analysisRunId++;
    this.emitAnalysisProgress(this.analysisRunId, {
      phase: 'done',
      done: 0,
      total: 0,
      label: 'Cancelled',
    });
  }

  async startReembedFaces(): Promise<AnalyzeResult> {
    const { index, settings, emit } = this.deps;
    this.invalidateFaceReviewCache();
    const runId = ++this.analysisRunId;
    this.aiAnalysisCancelled = false;
    const onProgress = (p: AiProgress) => this.emitAnalysisProgress(runId, p);
    const run = async () => {
      if (runId !== this.analysisRunId) {
        onProgress({ phase: 'done', done: 0, total: 0, label: 'Cancelled' });
        return { analyzed: 0, skipped: 0, failed: 0 };
      }
      const photos: import('../../../src/shared/types').PhotoRecord[] = [];
      for (const batch of this.deps.repositories.catalog.iterPhotoRecords(500, {
        orderBy: 'date-desc',
      })) {
        photos.push(...batch);
      }
      return (await import('../ai/analysisJob')).runReembedJob(
        photos,
        settings.get(),
        onProgress,
        () => this.aiAnalysisCancelled,
        this.faceProviderContext(),
      );
    };
    const result = this.aiAnalysisChain.then(run, run);
    this.aiAnalysisChain = result.then(
      () => undefined,
      () => undefined,
    );
    const analysisResult = await result;
    if (!this.aiAnalysisCancelled && analysisResult.analyzed > 0) {
      this.scheduleReviewQueueRebuild();
      this.schedulePostAnalysisClustering();
    }
    emit('photos:changed', null);
    return analysisResult;
  }

  syncAiData(sinceRevision: number): AiSyncResult {
    const { index, metadataStore } = this.deps;
    const edited = listEditedPhotoIds();
    index.setHasEditsFn((id) => edited.has(id));
    index.setGetMetadataFn((id) => metadataStore.getForSummary(id));
    const photoIds = getPhotoIdsChangedSince(sinceRevision);
    const updated: PhotoSummary[] = [];
    for (const id of photoIds) {
      const photo = index.get(id);
      if (!photo) continue;
      updated.push(
        enrichSummary(
          toSummary(photo, {
            hasEdits: edited.has(id),
            metadata: metadataStore.getForSummary(id),
          }),
        ),
      );
    }
    return { revision: getAiRevision(), updated };
  }

  getPhotoAnalysis(photoId: string): PhotoAnalysisDetail | null {
    const photo = this.deps.index.get(photoId);
    if (!photo) return null;
    const analysisStore = getAnalysisStore();
    const facesStore = getFacesStore();
    const peopleStore = getPeopleStore();
    const faces = facesStore.getByPhoto(photoId);
    const personIds = [...new Set(faces.map((f) => f.personId).filter(Boolean))] as string[];
    const people = personIds.map((id) => peopleStore.get(id)!).filter(Boolean);
    return {
      analysis: analysisStore.get(photoId),
      faces,
      people,
    };
  }

  /** Fast people list for initial UI paint — no indexed-photo filtering or avatar I/O. */
  listPeopleBasic(): PersonWithStats[] {
    const peopleStore = getPeopleStore();
    const locationIds = this.getActiveLocationIds();
    const statsByPerson = this.deps.repositories.facesStats.getPersonStatsMap(locationIds);
    return peopleStore.getAll().map((person) => {
      const stats = statsByPerson.get(person.id);
      return {
        ...person,
        photoCount: stats?.photoCount ?? 0,
        faceCount: stats?.faceCount ?? 0,
        thumbnailFaceId: person.representativeFaceId ?? stats?.firstFaceId,
      };
    });
  }

  listPeople(): PersonWithStats[] {
    const peopleStore = getPeopleStore();
    const locationIds = this.getActiveLocationIds();
    const statsByPerson = this.deps.repositories.facesStats.getPersonStatsMap(locationIds);
    const result = peopleStore.getAll().map((person) => {
      const stats = statsByPerson.get(person.id);
      const sampleFaceIds = this.deps.repositories.facesStats.getIndexedFaceSampleIds(
        person.id,
        locationIds,
        person.representativeFaceId,
      );
      const thumbnailFaceId = sampleFaceIds[0] ?? person.representativeFaceId ?? stats?.firstFaceId;
      return {
        ...person,
        photoCount: stats?.photoCount ?? 0,
        faceCount: stats?.faceCount ?? 0,
        thumbnailFaceId,
        sampleFaceIds,
      };
    });
    setImmediate(() => this.syncPersonAvatars(result));
    return result;
  }

  private buildPersonWithStats(person: Person): PersonWithStats {
    const locationIds = this.getActiveLocationIds();
    const statsByPerson = this.deps.repositories.facesStats.getPersonStatsMap(locationIds);
    const stats = statsByPerson.get(person.id);
    const sampleFaceIds = this.deps.repositories.facesStats.getIndexedFaceSampleIds(
      person.id,
      locationIds,
      person.representativeFaceId,
    );
    const thumbnailFaceId = sampleFaceIds[0] ?? person.representativeFaceId ?? stats?.firstFaceId;
    return {
      ...person,
      photoCount: stats?.photoCount ?? 0,
      faceCount: stats?.faceCount ?? 0,
      thumbnailFaceId,
      sampleFaceIds,
    };
  }

  /** Bump photo index revisions so query search picks up updated person names. */
  private refreshSearchIndexForPhotos(photoIds: Iterable<string>): void {
    const ids = [...new Set(photoIds)];
    if (ids.length > 0) this.scan.refreshPhotosInIndex(ids);
  }

  private syncPersonAvatars(people: PersonWithStats[]): void {
    const peopleStore = getPeopleStore();
    for (const person of people) {
      const thumbnailFaceId = person.thumbnailFaceId;
      if (
        thumbnailFaceId &&
        person.representativeFaceId &&
        thumbnailFaceId !== person.representativeFaceId &&
        !hasPersonAvatar(person.id)
      ) {
        peopleStore.update(person.id, { representativeFaceId: thumbnailFaceId });
        persistPersonAvatarFromRepresentativeFace(person.id, thumbnailFaceId);
      } else if (person.representativeFaceId && !hasPersonAvatar(person.id)) {
        persistPersonAvatarFromRepresentativeFace(person.id, person.representativeFaceId);
      }
    }
  }

  createPerson(name: string, representativeFaceId?: string) {
    const person = getPeopleStore().create(name, representativeFaceId);
    if (representativeFaceId) {
      persistPersonAvatarFromRepresentativeFace(person.id, representativeFaceId);
    }
    return person;
  }

  listPersonFaces(personId: string) {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const person = peopleStore.get(personId);
    if (!person) throw new Error('Person not found.');
    const allFaceIds = facesStore.getFaceIdsByPerson(personId);
    const faceIds = this.pickIndexedFaceIds(allFaceIds, person.representativeFaceId, allFaceIds.length);
    const faces = faceIds
      .map((faceId) => {
        const face = facesStore.get(faceId);
        return face ? { faceId, photoId: face.photoId, box: face.box } : null;
      })
      .filter((row): row is { faceId: string; photoId: string; box: FaceBox } => !!row);
    return {
      representativeFaceId: person.representativeFaceId,
      faceIds,
      faces,
    };
  }

  getPersonDetail(personId: string): PersonDetail {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const person = peopleStore.get(personId);
    if (!person) throw new Error('Person not found.');

    const personWithStats = this.buildPersonWithStats(person);

    const faces = facesStore
      .getFaceIdsByPerson(personId)
      .map((faceId) => {
        const meta = facesStore.getFaceCropMeta(faceId);
        return meta ? { faceId, photoId: meta.photoId } : null;
      })
      .filter(
        (row): row is { faceId: string; photoId: string } =>
          !!row && this.isPhotoIndexedCached(row.photoId),
      );

    const photoIds = [...new Set(faces.map((f) => f.photoId))];
    const { index } = this.deps;
    photoIds.sort((a, b) => {
      const aMtime = index.get(a)?.mtimeMs ?? 0;
      const bMtime = index.get(b)?.mtimeMs ?? 0;
      return bMtime - aMtime;
    });

    return {
      person: personWithStats,
      photoIds,
      faces,
    };
  }

  exportPerson(personId: string, destDir: string): Promise<PersonExportResult> {
    const { index, settings, metadataStore } = this.deps;
    return exportPersonToFolder(personId, destDir, {
      getPersonDetail: (id) => this.getPersonDetail(id),
      getPhoto: (id) => index.get(id),
      getPhotoAnalysis: (id) => this.getPhotoAnalysis(id),
      getMetadata: (id) => metadataStore.get(id),
      getLocation: (locationId) => settings.get().locations.find((l) => l.id === locationId),
    });
  }

  exportPhotos(
    photoIds: string[],
    destDir: string,
    collectionTitle = 'Library export',
    highlightPersonId?: string,
  ): Promise<PhotosExportResult> {
    const { index, settings, metadataStore } = this.deps;
    return exportPhotosToFolder(
      {
        photoIds,
        destDir,
        collectionTitle,
        highlightPersonId,
        preserveAppleOriginalsOnExport: settings.get().preserveAppleOriginalsOnExport !== false,
      },
      {
        getPhoto: (id) => index.get(id),
        getPhotoAnalysis: (id) => this.getPhotoAnalysis(id),
        getMetadata: (id) => metadataStore.get(id),
        getLocation: (locationId) => settings.get().locations.find((l) => l.id === locationId),
      },
    );
  }

  clearAllPlaceholders(): ClearPlaceholdersResult {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const placeholders = peopleStore.getPlaceholders();
    let facesUnassigned = 0;
    for (const person of placeholders) {
      facesUnassigned += facesStore.getByPerson(person.id).length;
      this.deletePerson(person.id);
    }
    return { deleted: placeholders.length, facesUnassigned };
  }

  getPlaceholderCount(): number {
    return countPlaceholders();
  }

  updatePerson(personId: string, patch: PersonUpdatePatch) {
    const { emit } = this.deps;
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const existing = peopleStore.get(personId);
    if (!existing) throw new Error('Person not found.');

    const faceChanging =
      patch.representativeFaceId !== undefined &&
      patch.representativeFaceId !== existing.representativeFaceId;
    const repFaceId = patch.representativeFaceId ?? existing.representativeFaceId;

    if (patch.representativeFaceId !== undefined) {
      const face = facesStore.get(patch.representativeFaceId);
      if (!face || face.personId !== personId) {
        throw new Error('Face does not belong to this person.');
      }
    }

    if (patch.avatarCropBox !== undefined && patch.avatarCropBox !== null && repFaceId) {
      const face = facesStore.get(repFaceId);
      const photo = face ? this.deps.index.get(face.photoId) : undefined;
      if (!face || !photo?.width || !photo?.height) {
        throw new Error('Cannot validate avatar crop for this face.');
      }
      if (!isValidAvatarCropBox(patch.avatarCropBox, photo.width, photo.height)) {
        throw new Error('Invalid avatar crop region.');
      }
    }

    const storePatch: Partial<
      Pick<Person, 'name' | 'representativeFaceId' | 'isPlaceholder'>
    > & { avatarCropBox?: FaceBox | null } = {};
    if (patch.name !== undefined) storePatch.name = patch.name;
    if (patch.representativeFaceId !== undefined) {
      storePatch.representativeFaceId = patch.representativeFaceId;
    }
    if (patch.confirmPlaceholder || (patch.name !== undefined && existing.isPlaceholder)) {
      storePatch.isPlaceholder = false;
    }

    if (faceChanging && patch.avatarCropBox === undefined) {
      storePatch.avatarCropBox = null;
    } else if (patch.avatarCropBox !== undefined) {
      storePatch.avatarCropBox = patch.avatarCropBox;
    }

    const updated = peopleStore.update(personId, storePatch);

    const shouldRegenerateAvatar =
      patch.representativeFaceId !== undefined ||
      patch.avatarCropBox !== undefined;
    if (shouldRegenerateAvatar && repFaceId) {
      if (patch.representativeFaceId !== undefined) {
        copyAvatarEmbeddingFromFace(personId, repFaceId);
      }
      const cropForGenerate =
        patch.avatarCropBox !== undefined
          ? patch.avatarCropBox
          : faceChanging
            ? null
            : updated.avatarCropBox;
      void generatePersonAvatar(personId, repFaceId, cropForGenerate).catch(() => undefined);
    }

    if (patch.name !== undefined || patch.confirmPlaceholder) {
      this.refreshSearchIndexForPhotos(facesStore.getPhotoIdsByPerson(personId));
    }
    this.invalidateFaceReviewCache();
    emit('photos:changed', null);
    return updated;
  }

  deletePerson(personId: string): void {
    const { emit } = this.deps;
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    if (!peopleStore.get(personId)) throw new Error('Person not found.');
    const photoIds = new Set(facesStore.reassignAllFromPerson(personId));
    peopleStore.delete(personId);
    deletePersonAvatar(personId);
    for (const photoId of this.reconcileFacePersonAssignments()) {
      photoIds.add(photoId);
    }
    this.scan.refreshPhotosInIndex(photoIds);
    this.invalidateFaceReviewCache();
    emit('photos:changed', null);
  }

  mergePeople(sourceId: string, targetId: string): Person {
    const { emit } = this.deps;
    if (sourceId === targetId) throw new Error('Cannot merge a person with themselves.');
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const source = peopleStore.get(sourceId);
    const target = peopleStore.get(targetId);
    if (!source || !target) throw new Error('Person not found.');

    const photoIds = facesStore.reassignAllFromPerson(sourceId, targetId);

    let repFaceId = target.representativeFaceId;
    if (!repFaceId || !this.isFaceIndexed(repFaceId)) {
      if (source.representativeFaceId && this.isFaceIndexed(source.representativeFaceId)) {
        repFaceId = source.representativeFaceId;
      } else {
        repFaceId = facesStore.getByPerson(targetId).find((f) => this.isFaceIndexed(f.id))?.id;
      }
      if (repFaceId) {
        peopleStore.update(targetId, { representativeFaceId: repFaceId });
        persistPersonAvatarFromRepresentativeFace(targetId, repFaceId);
      }
    }

    if (!hasPersonAvatar(targetId) && hasPersonAvatar(sourceId)) {
      copyPersonAvatar(sourceId, targetId);
    }
    const refreshedTarget = peopleStore.get(targetId);
    const refreshedSource = peopleStore.get(sourceId);
    if (
      refreshedTarget &&
      !refreshedTarget.avatarEmbedding?.length &&
      refreshedSource?.avatarEmbedding?.length
    ) {
      peopleStore.update(targetId, {
        avatarEmbedding: [...refreshedSource.avatarEmbedding],
        avatarEmbeddingVersion: refreshedSource.avatarEmbeddingVersion,
      });
    }

    peopleStore.merge(sourceId, targetId);
    deletePersonAvatar(sourceId);

    const affectedPhotoIds = new Set(photoIds);
    for (const photoId of this.reconcileFacePersonAssignments()) {
      affectedPhotoIds.add(photoId);
    }
    this.scan.refreshPhotosInIndex(affectedPhotoIds);
    this.invalidateFaceReviewCache();
    emit('photos:changed', null);
    return peopleStore.get(targetId)!;
  }

  assignFace(faceId: string, patch: FaceAssignPatch) {
    const { index, emit } = this.deps;
    const facesStore = getFacesStore();
    const peopleStore = getPeopleStore();
    const face = facesStore.get(faceId);
    if (!face) throw new Error('Face not found');

    let personId = patch.personId ?? undefined;
    if (patch.createPersonName) {
      const person = peopleStore.create(patch.createPersonName, faceId);
      personId = person.id;
      persistPersonAvatarFromRepresentativeFace(person.id, faceId);
    } else if (patch.personId === null) {
      personId = undefined;
    }

    const updated = facesStore.assignPerson(faceId, personId);
    if (!updated) throw new Error('Face not found');

    if (personId) {
      const person = peopleStore.get(personId);
      if (person && this.isFaceIndexed(faceId)) {
        if (!person.representativeFaceId || !this.isFaceIndexed(person.representativeFaceId)) {
          peopleStore.update(personId, { representativeFaceId: faceId });
          persistPersonAvatarFromRepresentativeFace(personId, faceId);
        }
      }
    }

    const photo = index.get(face.photoId);
    if (photo) index.upsert(photo);
    this.applyAssignmentFeedback([faceId], {
      personId,
      unassign: patch.personId === null,
    });
    emit('photos:changed', null);
    return updated;
  }

  assignFacesBatch(payload: FaceAssignBatchPayload): { updated: number; reviewDelta?: ReviewDeltaEvent } {
    const { emit } = this.deps;
    const { faceIds } = payload;
    if (!faceIds.length) throw new Error('No faces specified.');

    const facesStore = getFacesStore();
    const peopleStore = getPeopleStore();

    const existingFaces = batchGetFacesForReview(faceIds);
    for (const faceId of faceIds) {
      if (!existingFaces.has(faceId)) throw new Error(`Face not found: ${faceId}`);
    }

    let personId = payload.personId ?? undefined;
    if (payload.createPersonName) {
      const repFaceId = faceIds.find((id) => this.isFaceIndexed(id)) ?? faceIds[0];
      const person = peopleStore.create(payload.createPersonName, repFaceId);
      personId = person.id;
      persistPersonAvatarFromRepresentativeFace(person.id, repFaceId);
    } else if (payload.personId === null) {
      personId = undefined;
    } else if (personId && !peopleStore.get(personId)) {
      throw new Error('Person not found.');
    }

    const { faces, photoIds } = facesStore.assignPersonBatch(faceIds, personId);
    this.refreshSearchIndexForPhotos(photoIds);

    const reviewDelta = this.applyAssignmentFeedback(faceIds, {
      personId,
      unassign: payload.personId === null,
    });

    const deferredPersonId = personId;
    setImmediate(() => {
      if (deferredPersonId) {
        const person = peopleStore.get(deferredPersonId);
        if (person) {
          const repCandidate = faces.find((f) => this.isFaceIndexed(f.id))?.id;
          if (
            repCandidate &&
            (!person.representativeFaceId || !this.isFaceIndexed(person.representativeFaceId))
          ) {
            peopleStore.update(deferredPersonId, { representativeFaceId: repCandidate });
            persistPersonAvatarFromRepresentativeFace(deferredPersonId, repCandidate);
          }
        }
      }
      void this.reconcileFacePersonAssignments();
    });

    emit('photos:changed', null);
    return { updated: faces.length, ...(reviewDelta ? { reviewDelta } : {}) };
  }

  excludeFacesFromReviewCluster(
    payload: ExcludeFacesFromReviewPayload,
  ): ExcludeFacesFromReviewResult {
    const { emit } = this.deps;
    const { faceIds } = payload;
    if (!faceIds.length) throw new Error('No faces specified.');

    const facesStore = getFacesStore();
    for (const faceId of faceIds) {
      const face = facesStore.get(faceId);
      if (!face) throw new Error(`Face not found: ${faceId}`);
      if (face.personId) throw new Error('Cannot exclude an assigned face from review.');
    }

    const reviewDelta = this.patchReviewQueueRemovingFaces(faceIds, {
      spawnSingletons: true,
      scheduleRebuild: 'debounced',
    });
    emit('photos:changed', null);
    return { ...(reviewDelta ? { reviewDelta } : {}) };
  }

  skipFacesFromReview(payload: SkipFacesFromReviewPayload): SkipFacesFromReviewResult {
    const { emit } = this.deps;
    const { faceIds } = payload;
    if (!faceIds.length) throw new Error('No faces specified.');

    const facesStore = getFacesStore();
    for (const faceId of faceIds) {
      const face = facesStore.get(faceId);
      if (!face) throw new Error(`Face not found: ${faceId}`);
      if (face.personId) throw new Error('Cannot skip an assigned face from review.');
    }

    facesStore.setReviewSkipped(faceIds, true);
    const reviewDelta = this.patchReviewQueueRemovingFaces(faceIds, {
      spawnSingletons: false,
      scheduleRebuild: 'never',
    });
    emit('photos:changed', null);
    return { ...(reviewDelta ? { reviewDelta } : {}) };
  }

  deleteFacesBatch(payload: DeleteFacesBatchPayload): DeleteFacesBatchResult {
    const { emit } = this.deps;
    const uniqueIds = [...new Set(payload.faceIds.filter(Boolean))];
    if (!uniqueIds.length) throw new Error('No faces specified.');

    const facesStore = getFacesStore();
    const facesToDelete: Array<{ faceId: string; photoId: string }> = [];
    for (const faceId of uniqueIds) {
      const face = facesStore.get(faceId);
      if (!face) throw new Error(`Face not found: ${faceId}`);
      if (face.personId) throw new Error('Cannot delete an assigned face from review.');
      facesToDelete.push({ faceId, photoId: face.photoId });
    }

    const photoIds = new Set<string>();
    for (const { faceId, photoId } of facesToDelete) {
      deleteFaceCrop(faceId);
      if (!facesStore.deleteFace(faceId)) throw new Error(`Face not found: ${faceId}`);
      photoIds.add(photoId);
    }

    this.updateAnalysisAfterFaceDeletes(facesToDelete.map((f) => f.faceId), photoIds);
    this.scan.refreshPhotosInIndex(photoIds);

    const reviewDelta = this.patchReviewQueueRemovingFaces(uniqueIds, {
      spawnSingletons: false,
      scheduleRebuild: 'never',
    });
    emit('photos:changed', null);
    return { deleted: uniqueIds.length, ...(reviewDelta ? { reviewDelta } : {}) };
  }

  includeFacesInReview(payload: IncludeFacesInReviewPayload): IncludeFacesInReviewResult {
    const { emit } = this.deps;
    const { faceIds } = payload;
    if (!faceIds.length) throw new Error('No faces specified.');

    const facesStore = getFacesStore();
    for (const faceId of faceIds) {
      const face = facesStore.get(faceId);
      if (!face) throw new Error(`Face not found: ${faceId}`);
      if (face.personId) throw new Error('Cannot include an assigned face in review.');
    }

    facesStore.setReviewSkipped(faceIds, false);
    this.invalidateFaceReviewCache();
    this.scheduleDebouncedReviewQueueRebuild();
    emit('photos:changed', null);
    return {};
  }

  getFaceMatchSuggestions(faceId: string): PersonMatchCandidate[] {
    const facesStore = getFacesStore();
    const face = facesStore.get(faceId);
    if (!face) throw new Error('Face not found');
    if (!face.embedding.length) return [];

    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    if (ai.faceTier === 'cloud') return [];

    const profiles = this.getOrBuildPersonProfiles();
    return buildTopMatches(face.embedding, profiles, getMatchOptionsFromSettings(ai));
  }

  private getOrBuildPersonProfiles(): PersonProfile[] {
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    if (ai.faceTier === 'cloud') {
      this.cachedPersonProfiles = [];
      return [];
    }
    if (this.cachedPersonProfiles !== null) {
      return this.cachedPersonProfiles;
    }
    const confirmedPeople = getPeopleStore().getAll().filter((p) => !p.isPlaceholder);
    const embeddingVersion = getExpectedEmbeddingVersion(ai);
    this.cachedPersonProfiles = buildPersonProfiles(
      this.deps.repositories.facesStats.loadAssignedFaces(
        this.getActiveLocationIds(),
        embeddingVersion,
      ),
      confirmedPeople,
      embeddingVersion,
    );
    return this.cachedPersonProfiles;
  }

  getUnifiedReviewQueue(preview?: ReviewPreviewOptions): Promise<UnifiedReviewQueue> {
    return this.getFaceReviewQueue(preview);
  }

  private getActiveLocationIds(): string[] {
    return this.deps.settings.get().locations.map((location) => location.id);
  }

  private getReviewFacesLoadOptions(
    normalizedAi: ReturnType<typeof normalizeAiSettings>,
  ): ReviewFacesLoadOptions {
    return reviewFacesLoadOptions(
      getExpectedEmbeddingVersion(normalizedAi),
      normalizedAi.faceTier,
    );
  }

  private getTagReviewCacheKey(): string {
    const minConf = normalizeAiSettings(this.deps.settings.get().ai).minSceneTagConfidence;
    return JSON.stringify({
      locationIds: this.getActiveLocationIds(),
      minConf,
    });
  }

  private countReviewEligibleFaces(options: ReviewFacesLoadOptions): number {
    return this.deps.repositories.facesStats.countReviewEligible(
      this.getActiveLocationIds(),
      options,
    );
  }

  private loadReviewEligibleFaces(options: ReviewFacesLoadOptions): FaceRecord[] {
    return this.deps.repositories.facesStats.loadReviewEligibleFaces(
      this.getActiveLocationIds(),
      options,
    );
  }

  getReviewQueueStats(): ReviewQueueStats {
    const normalizedAi = normalizeAiSettings(this.deps.settings.get().ai);
    const reviewLoadOptions = this.getReviewFacesLoadOptions(normalizedAi);
    const placeholderCount = countPlaceholders();
    const minConf = normalizedAi.minSceneTagConfidence;
    const tagStats = useSqliteAnalysis()
      ? this.deps.repositories.tagReview.getStats(
          { locationIds: this.getActiveLocationIds() },
          minConf,
        )
      : (() => {
          const tags = this.getTagReviewGroups();
          return {
            tagReviewCount: tags.length,
            pendingTags: tags.reduce((sum, g) => sum + g.photoCount, 0),
          };
        })();
    const { tagReviewCount, pendingTags } = tagStats;
    const unassignedFaces = this.countReviewEligibleFaces(reviewLoadOptions);

    if (this.faceReviewCache && !this.faceReviewBuildPromise) {
      const faceReviewCount = this.faceReviewCache.faces.length;
      return {
        unassignedFaces,
        pendingTags,
        placeholderCount,
        badgeCount: faceReviewCount + tagReviewCount,
        queueReady: true,
        faceReviewCount,
        tagReviewCount,
      };
    }

    const faceReviewCount = this.sanitizedPartialFaceReviewCount();
    const clustersReady = faceReviewCount > 0 ? faceReviewCount : undefined;
    const facesProcessed = this.faceReviewBuildProgress?.done;
    const facesTotal = this.faceReviewBuildProgress?.total;

    return {
      unassignedFaces,
      pendingTags,
      placeholderCount,
      badgeCount: faceReviewCount + tagReviewCount,
      queueReady: false,
      faceReviewCount: faceReviewCount > 0 ? faceReviewCount : undefined,
      tagReviewCount,
      clustersReady,
      facesProcessed,
      facesTotal,
    };
  }

  private buildPartialReviewQueue(
    tags: TagReviewGroup[],
    unassignedFaces: number,
    placeholderCount: number,
  ): UnifiedReviewQueue {
    const faces = this.sanitizeFaceReviewItems(
      [...this.faceReviewPartialCache.values()].sort(
        (a, b) => b.faceIds.length - a.faceIds.length,
      ),
    );
    const suggestedMatches = faces.filter((f) => f.kind === 'suggested_match').length;
    const pendingTags = tags.reduce((sum, g) => sum + g.photoCount, 0);
    return {
      faces,
      tags,
      stats: {
        unassignedFaces,
        suggestedMatches,
        pendingTags,
        placeholderCount,
      },
      partial: true,
    };
  }

  async getFaceReviewQueue(preview?: ReviewPreviewOptions): Promise<UnifiedReviewQueue> {
    const ai = { ...DEFAULT_AI_SETTINGS, ...this.deps.settings.get().ai };
    const normalizedAi = normalizeAiSettings(ai);
    const clusterThreshold =
      preview?.clusterThreshold ?? getClusterThresholdFromSettings(normalizedAi);
    const matchOptions = getMatchOptionsFromSettings(normalizedAi);
    if (preview?.matchMinScore !== undefined) matchOptions.minScore = preview.matchMinScore;
    if (preview?.matchMinMargin !== undefined) matchOptions.minMargin = preview.matchMinMargin;
    const embeddingVersion = getExpectedEmbeddingVersion(normalizedAi);
    const cacheKey = JSON.stringify({ clusterThreshold, matchOptions, embeddingVersion });

    if (!preview && this.faceReviewCache && this.faceReviewCacheKey === cacheKey) {
      return this.faceReviewCache;
    }

    if (
      !preview &&
      this.faceReviewBuildPromise &&
      this.faceReviewBuildCacheKey === cacheKey
    ) {
      if (this.faceReviewPartialCache.size > 0) {
        const tags = this.getTagReviewGroups();
        const unassignedIndexed = this.countReviewEligibleFaces(
          this.getReviewFacesLoadOptions(normalizedAi),
        );
        return this.buildPartialReviewQueue(
          tags,
          unassignedIndexed,
          countPlaceholders(),
        );
      }
      return this.faceReviewBuildPromise;
    }

    const buildPromise = this.buildUnifiedReviewQueue(
      normalizedAi,
      clusterThreshold,
      matchOptions,
      embeddingVersion,
      cacheKey,
      !!preview,
    );

    if (preview) {
      return buildPromise;
    }

    this.faceReviewBuildCacheKey = cacheKey;
    this.faceReviewBuildPromise = buildPromise.finally(() => {
      if (this.faceReviewBuildPromise === buildPromise) {
        this.faceReviewBuildPromise = null;
        this.faceReviewBuildCacheKey = null;
      }
    });
    return this.faceReviewBuildPromise;
  }

  settingsAffectReviewQueue(
    before: ReturnType<typeof normalizeAiSettings>,
    after: ReturnType<typeof normalizeAiSettings>,
  ): boolean {
    const beforeThreshold = getClusterThresholdFromSettings(before);
    const afterThreshold = getClusterThresholdFromSettings(after);
    const beforeMatch = getMatchOptionsFromSettings(before);
    const afterMatch = getMatchOptionsFromSettings(after);
    return (
      beforeThreshold !== afterThreshold ||
      beforeMatch.minScore !== afterMatch.minScore ||
      beforeMatch.minMargin !== afterMatch.minMargin ||
      getExpectedEmbeddingVersion(before) !== getExpectedEmbeddingVersion(after)
    );
  }

  refreshFaceReviewQueue(): Promise<UnifiedReviewQueue> {
    this.invalidateFaceReviewCache();
    this.faceReviewBuildPromise = null;
    this.faceReviewBuildCacheKey = null;
    return this.getFaceReviewQueue();
  }

  async runAutoAssignPass(options?: AutoAssignPassOptions): Promise<AutoAssignPassResult> {
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    if (ai.faceTier === 'cloud') {
      throw new Error('Auto-assign is not available with cloud face detection.');
    }

    const facesStore = getFacesStore();
    const peopleStore = getPeopleStore();
    const embeddingVersion = getExpectedEmbeddingVersion(ai);
    const matchOptions = getAutoAssignMatchOptionsFromSettings(ai, options);
    const reviewLoadOptions = this.getReviewFacesLoadOptions(ai);
    const allFaces = this.loadReviewEligibleFaces(reviewLoadOptions);
    const isEligible = (face: FaceRecord) => isFaceEligibleForReview(face, () => true);
    const scanned = allFaces.filter(isEligible).length;
    const { emit } = this.deps;

    const emitAutoAssignProgress = (progress: AutoAssignProgress) => {
      emit('ai:autoAssignProgress', progress);
    };

    const assignments = await collectAutoAssignMatches(
      allFaces,
      (length) =>
        buildAutoAssignProfiles(
          peopleStore,
          { forEmbeddingVersion: embeddingVersion, queryEmbeddingLength: length },
          facesStore,
        ),
      matchOptions,
      isEligible,
      async (done, total) => {
        emitAutoAssignProgress({ phase: 'scanning', done, total });
      },
    );

    let assigned = 0;
    const photoIds = new Set<string>();
    const assignTotal = [...assignments.values()].reduce((sum, faceIds) => sum + faceIds.length, 0);

    emitAutoAssignProgress({ phase: 'assigning', done: 0, total: assignTotal, assigned: 0 });

    for (const [personId, faceIds] of assignments) {
      const { faces, photoIds: batchPhotoIds } = facesStore.assignPersonBatch(faceIds, personId);
      assigned += faces.length;
      for (const id of batchPhotoIds) photoIds.add(id);

      const person = peopleStore.get(personId);
      if (person) {
        const repCandidate = faces.find((f) => this.isFaceIndexed(f.id))?.id;
        if (
          repCandidate &&
          (!person.representativeFaceId || !this.isFaceIndexed(person.representativeFaceId))
        ) {
          peopleStore.update(personId, { representativeFaceId: repCandidate });
          persistPersonAvatarFromRepresentativeFace(personId, repCandidate);
        }
      }

      emitAutoAssignProgress({
        phase: 'assigning',
        done: assigned,
        total: assignTotal,
        assigned,
      });
      await new Promise<void>((resolve) => setImmediate(resolve));
    }

    for (const photoId of this.reconcileFacePersonAssignments()) {
      photoIds.add(photoId);
    }
    if (photoIds.size > 0) {
      this.scan.refreshPhotosInIndex(photoIds);
    }

    this.invalidateFaceReviewCache();
    this.faceReviewBuildPromise = null;
    this.faceReviewBuildCacheKey = null;
    const queue = await this.getFaceReviewQueue();
    emit('photos:changed', null);

    return { scanned, assigned, queue };
  }

  previewAutoAssignPass(options?: AutoAssignPassOptions): AutoAssignPassPreview {
    const { scanned, assignments } = this.collectAutoAssignMatches(options);
    let wouldAssign = 0;
    for (const faceIds of assignments.values()) {
      wouldAssign += faceIds.length;
    }
    return { scanned, wouldAssign };
  }

  private collectAutoAssignMatches(options?: AutoAssignPassOptions): {
    scanned: number;
    assignments: Map<string, string[]>;
  } {
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    if (ai.faceTier === 'cloud') {
      throw new Error('Auto-assign is not available with cloud face detection.');
    }

    const facesStore = getFacesStore();
    const peopleStore = getPeopleStore();
    const embeddingVersion = getExpectedEmbeddingVersion(ai);
    const matchOptions = getAutoAssignMatchOptionsFromSettings(ai, options);
    const reviewLoadOptions = this.getReviewFacesLoadOptions(ai);
    const allFaces = this.loadReviewEligibleFaces(reviewLoadOptions);
    const isEligible = (face: FaceRecord) => isFaceEligibleForReview(face, () => true);
    const scanned = allFaces.filter(isEligible).length;

    const assignments = collectAutoAssignMatches(
      allFaces,
      (length) =>
        buildAutoAssignProfiles(
          peopleStore,
          { forEmbeddingVersion: embeddingVersion, queryEmbeddingLength: length },
          facesStore,
        ),
      matchOptions,
      isEligible,
    );

    return { scanned, assignments };
  }

  private async buildUnifiedReviewQueue(
    normalizedAi: ReturnType<typeof normalizeAiSettings>,
    clusterThreshold: number,
    matchOptions: MatchOptions,
    embeddingVersion: number,
    cacheKey: string,
    isPreview: boolean,
  ): Promise<UnifiedReviewQueue> {
    const generation = this.reviewBuildGeneration;
    const peopleStore = getPeopleStore();
    const confirmedPeople = peopleStore.getAll().filter((p) => !p.isPlaceholder);
    const reviewLoadOptions = this.getReviewFacesLoadOptions(normalizedAi);
    const locationIds = this.getActiveLocationIds();
    const reviewEligibleFaces = this.loadReviewEligibleFaces(reviewLoadOptions);
    const indexedFaceIds = reviewEligibleFaces.map((f) => f.id);

    const tags = this.getTagReviewGroups();
    const unassignedFaces = reviewEligibleFaces.filter((f) =>
      isFaceEligibleForReview(f, () => true),
    ).length;
    const placeholderCount = countPlaceholders();

    if (!isPreview) {
      this.faceReviewPartialCache.clear();
      this.faceReviewBuildProgress = {
        phase: 'clustering',
        done: 0,
        total: unassignedFaces,
        clustersReady: 0,
      };
      this.cachedPersonProfiles =
        normalizedAi.faceTier === 'cloud'
          ? []
          : buildPersonProfiles(
              this.deps.repositories.facesStats.loadAssignedFaces(locationIds, embeddingVersion),
              confirmedPeople,
              embeddingVersion,
            );
    }

    const onBatch = !isPreview
      ? async (items: FaceReviewItem[], progress: ClusterProgress) => {
          if (generation !== this.reviewBuildGeneration) return;
          const sanitizedBatch = this.sanitizeFaceReviewItems(items);
          const sanitizedIds = new Set(sanitizedBatch.map((item) => item.id));
          for (const item of items) {
            if (sanitizedIds.has(item.id)) continue;
            this.faceReviewPartialCache.delete(item.id);
          }
          for (const item of sanitizedBatch) {
            this.faceReviewPartialCache.set(item.id, item);
          }
          this.faceReviewBuildProgress = progress;
          const payload: ClusterProgressEvent = {
            progress,
            items: sanitizedBatch,
            tags,
            partial: progress.phase !== 'done',
          };
          this.deps.emit('ai:clusterProgress', payload);
        }
      : undefined;

    const faces = this.sanitizeFaceReviewItems(
      await runReviewQueueFacesBuild(
        {
          allFaces: reviewEligibleFaces,
          assignedFaces: this.deps.repositories.facesStats.loadAssignedFaces(
            locationIds,
            embeddingVersion,
          ),
          confirmedPeople,
          embeddingVersion,
          faceTier: normalizedAi.faceTier,
          clusterThreshold,
          matchOptions,
          indexedFaceIds,
        },
        onBatch,
      ),
    );

    if (generation !== this.reviewBuildGeneration) {
      if (this.faceReviewPartialCache.size > 0) {
        return this.buildPartialReviewQueue(
          tags,
          this.countReviewEligibleFaces(this.getReviewFacesLoadOptions(normalizedAi)),
          placeholderCount,
        );
      }
      return (
        this.faceReviewCache ?? {
          faces: [],
          tags: [],
          stats: {
            unassignedFaces: 0,
            suggestedMatches: 0,
            pendingTags: 0,
            placeholderCount: 0,
          },
        }
      );
    }

    const suggestedMatches = faces.filter((f) => f.kind === 'suggested_match').length;
    const pendingTags = tags.reduce((sum, g) => sum + g.photoCount, 0);

    const queue: UnifiedReviewQueue = {
      faces,
      tags,
      stats: {
        unassignedFaces,
        suggestedMatches,
        pendingTags,
        placeholderCount,
      },
      partial: false,
    };

    if (!isPreview) {
      this.faceReviewPartialCache.clear();
      this.faceReviewBuildProgress = null;
      this.faceReviewCache = queue;
      this.faceReviewCacheKey = cacheKey;
      const { emit } = this.deps;
      const payload: ReviewQueueReadyEvent = {
        badgeCount: faces.length + tags.length,
        faceReviewCount: faces.length,
        tagReviewCount: tags.length,
        unassignedFaces,
        pendingTags,
        placeholderCount,
      };
      emit('ai:reviewQueueReady', payload);
    }

    return queue;
  }

  getTagReviewGroups(forceRefresh = false): TagReviewGroup[] {
    const cacheKey = this.getTagReviewCacheKey();
    if (!forceRefresh && this.tagReviewCache?.key === cacheKey) {
      return this.tagReviewCache.groups;
    }

    const { index, metadataStore } = this.deps;
    let groups: TagReviewGroup[];
    if (useSqliteAnalysis()) {
      const minConf = normalizeAiSettings(this.deps.settings.get().ai).minSceneTagConfidence;
      groups = this.deps.repositories.tagReview.getGroups(
        { locationIds: this.getActiveLocationIds() },
        minConf,
      );
    } else {
      const analysisStore = getAnalysisStore();
      const byTag = new Map<string, { photoIds: string[]; scores: number[] }>();

      for (const entry of analysisStore.getAll()) {
        if (entry.status !== 'done') continue;
        if (!index.get(entry.photoId)) continue;

        const existingTags = new Set(
          (metadataStore.get(entry.photoId)?.tags ?? []).map((t) => t.toLowerCase()),
        );
        const pending = entry.suggestedTags.filter((t) => !existingTags.has(t.toLowerCase()));
        if (pending.length === 0) continue;

        const sceneByTag = new Map(entry.sceneTags.map((s) => [s.tag.toLowerCase(), s.score]));

        for (const tag of pending) {
          const group = byTag.get(tag) ?? { photoIds: [], scores: [] };
          group.photoIds.push(entry.photoId);
          const score = sceneByTag.get(tag.toLowerCase());
          if (score !== undefined) group.scores.push(score);
          byTag.set(tag, group);
        }
      }

      groups = [...byTag.entries()]
        .map(([tag, { photoIds, scores }]) => ({
          tag,
          photoIds,
          photoCount: photoIds.length,
          avgConfidence:
            scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : undefined,
        }))
        .sort((a, b) => b.photoCount - a.photoCount);
    }

    this.tagReviewCache = { key: cacheKey, groups };
    return groups;
  }

  acceptSuggestedTagsBatch(payload: AcceptTagsBatchPayload): AcceptTagsBatchResult {
    const groups = this.getTagReviewGroups();
    const group = groups.find((g) => g.tag === payload.tag);
    if (!group) return { updated: 0 };

    const photoIds = payload.photoIds?.length
      ? payload.photoIds.filter((id) => group.photoIds.includes(id))
      : group.photoIds;

    let updated = 0;
    for (const photoId of photoIds) {
      this.acceptSuggestedTags({ photoId, tags: [payload.tag] });
      updated++;
    }
    const reviewDelta = this.buildTagReviewDelta(payload.tag, group, payload.photoIds);
    if (reviewDelta) {
      this.deps.emit('ai:reviewDelta', reviewDelta);
    }
    return { updated, ...(reviewDelta ? { reviewDelta } : {}) };
  }

  dismissSuggestedTagsBatch(payload: DismissTagsBatchPayload): DismissTagsBatchResult {
    if (payload.tag.toLowerCase() === NSFW_SUGGESTED_TAG) {
      const groups = this.getTagReviewGroups();
      const group = groups.find((g) => g.tag === payload.tag);
      if (!group) return { updated: 0 };
      const photoIds = payload.photoIds?.length
        ? payload.photoIds.filter((id) => group.photoIds.includes(id))
        : group.photoIds;
      return this.clearNsfwFlag({ photoIds });
    }

    const analysisStore = getAnalysisStore();
    const groups = this.getTagReviewGroups();
    const group = groups.find((g) => g.tag === payload.tag);
    if (!group) return { updated: 0 };

    const photoIds = payload.photoIds?.length
      ? payload.photoIds.filter((id) => group.photoIds.includes(id))
      : group.photoIds;

    const tagLower = payload.tag.toLowerCase();
    let updated = 0;
    for (const photoId of photoIds) {
      const analysis = analysisStore.get(photoId);
      if (!analysis) continue;
      const nextTags = analysis.suggestedTags.filter((t) => t.toLowerCase() !== tagLower);
      if (nextTags.length === analysis.suggestedTags.length) continue;
      analysisStore.upsert({ ...analysis, suggestedTags: nextTags });
      updated++;
    }
    this.tagReviewCache = null;
    this.deps.emit('photos:changed', null);
    const reviewDelta = this.buildTagReviewDelta(payload.tag, group, payload.photoIds);
    if (reviewDelta) {
      this.deps.emit('ai:reviewDelta', reviewDelta);
    }
    return { updated, ...(reviewDelta ? { reviewDelta } : {}) };
  }

  clearNsfwFlag(payload: ClearNsfwFlagPayload): { updated: number } {
    const analysisStore = getAnalysisStore();
    const photoIds = [...new Set(payload.photoIds.filter(Boolean))];
    let updated = 0;
    for (const photoId of photoIds) {
      const analysis = analysisStore.get(photoId);
      if (!analysis || !photoHasActiveNsfwFlag(analysis)) continue;
      analysisStore.upsert(clearNsfwFlagOnAnalysis(analysis));
      updated++;
    }
    if (updated > 0) {
      this.scan.refreshPhotosInIndex(photoIds);
      this.invalidateFaceReviewCache();
      this.deps.emit('photos:changed', null);
    }
    return { updated };
  }

  resetAllNsfwFlags(): { updated: number } {
    if (useSqliteAnalysis()) {
      const photoIds = resetAllNsfwFlagsInLibrary();
      if (photoIds.length > 0) {
        this.scan.refreshPhotosInIndex(photoIds);
        this.invalidateFaceReviewCache();
        this.deps.emit('photos:changed', null);
      }
      return { updated: photoIds.length };
    }

    const analysisStore = getAnalysisStore();
    const photoIds: string[] = [];
    let updated = 0;
    for (const analysis of analysisStore.getAll()) {
      if (!photoHasNsfwState(analysis)) continue;
      analysisStore.upsert(resetNsfwOnAnalysis(analysis));
      photoIds.push(analysis.photoId);
      updated++;
    }
    if (updated > 0) {
      this.scan.refreshPhotosInIndex(photoIds);
      this.invalidateFaceReviewCache();
      this.deps.emit('photos:changed', null);
    }
    return { updated };
  }

  async createManualFace(photoId: string, box: FaceBox): Promise<FaceRecord> {
    const { index, emit } = this.deps;
    const photo = index.get(photoId);
    if (!photo) throw new Error('Photo not found');

    if (box.w < MIN_FACE_BOX_SIZE || box.h < MIN_FACE_BOX_SIZE) {
      throw new Error('Face region is too small.');
    }

    const normalized = normalizeFaceBox(box);
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    const location = this.deps.settings.get().locations.find((l) => l.id === photo.locationId);
    const diskPath = await resolvePhotoDiskPath(photo, location);
    const sourcePath = resolveEffectivePhotoPath(photoId, diskPath);

    const { embedding, confidence, embeddingVersion } = await embedFaceRegion(
      sourcePath,
      photoId,
      normalized,
      ai,
      photo.kind,
    );
    const facesStore = getFacesStore();
    const face = facesStore.addFace(photoId, {
      box: normalized,
      embedding,
      confidence,
      embeddingVersion,
    });

    const analysisStore = getAnalysisStore();
    const existing = analysisStore.get(photoId);
    if (existing) {
      analysisStore.upsert({
        ...existing,
        faceIds: [...existing.faceIds, face.id],
      });
    } else {
      analysisStore.upsert({
        photoId,
        sceneTags: [],
        suggestedTags: [],
        faceIds: [face.id],
        analyzedAt: Date.now(),
        sourceMtimeMs: photo.mtimeMs,
        status: 'done',
      });
    }

    this.scan.refreshPhotosInIndex([photoId]);
    this.invalidateFaceReviewCache();
    emit('photos:changed', null);
    return face;
  }

  deleteFace(faceId: string): { reviewDelta?: ReviewDeltaEvent } {
    const { emit } = this.deps;
    const facesStore = getFacesStore();
    const face = facesStore.get(faceId);
    if (!face) throw new Error('Face not found');

    deleteFaceCrop(faceId);
    if (!facesStore.deleteFace(faceId)) throw new Error('Face not found');

    this.updateAnalysisAfterFaceDeletes([faceId], new Set([face.photoId]));
    this.scan.refreshPhotosInIndex([face.photoId]);

    const reviewDelta = this.patchReviewQueueRemovingFaces([faceId], {
      spawnSingletons: false,
      scheduleRebuild: 'never',
    });
    emit('photos:changed', null);
    return { ...(reviewDelta ? { reviewDelta } : {}) };
  }

  private updateAnalysisAfterFaceDeletes(deletedFaceIds: string[], photoIds: Set<string>): void {
    const deletedSet = new Set(deletedFaceIds);
    const analysisStore = getAnalysisStore();
    for (const photoId of photoIds) {
      const analysis = analysisStore.get(photoId);
      if (!analysis) continue;
      const faceIds = analysis.faceIds.filter((id) => !deletedSet.has(id));
      if (faceIds.length > 0) {
        analysisStore.upsert({ ...analysis, faceIds });
      } else {
        analysisStore.delete(photoId);
      }
    }
  }

  async updateFaceBox(faceId: string, box: FaceBox): Promise<FaceRecord> {
    const { index, emit } = this.deps;
    const facesStore = getFacesStore();
    const face = facesStore.get(faceId);
    if (!face) throw new Error('Face not found');

    const photo = index.get(face.photoId);
    if (!photo) throw new Error('Photo not found');

    const normalized = normalizeFaceBox(box);
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    const location = this.deps.settings.get().locations.find((l) => l.id === photo.locationId);
    const diskPath = await resolvePhotoDiskPath(photo, location);
    const sourcePath = resolveEffectivePhotoPath(face.photoId, diskPath);

    if (face.personId) {
      facesStore.assignPerson(faceId, undefined);
    }

    let embedding = face.embedding;
    let confidence = face.confidence;
    let embeddingVersion = face.embeddingVersion;
    try {
      const embedded = await embedFaceRegion(sourcePath, face.photoId, normalized, ai);
      embedding = embedded.embedding;
      confidence = embedded.confidence;
      embeddingVersion = embedded.embeddingVersion;
    } catch {
      // Keep the previous embedding when re-detect fails (e.g. tight manual crop).
    }

    deleteFaceCrop(faceId);
    const updated = facesStore.updateFace(faceId, {
      box: normalized,
      embedding,
      confidence,
      ...(embeddingVersion !== undefined ? { embeddingVersion } : {}),
    });
    if (!updated) throw new Error('Face not found');

    if (ai.faceAutoAssignEnabled && ai.faceTier !== 'cloud') {
      const peopleStore = getPeopleStore();
      const matchedPersonId = matchKnownPersonForAutoAssign(
        embedding,
        ai,
        peopleStore,
        facesStore,
        { forEmbeddingVersion: getExpectedEmbeddingVersion(ai) },
      );
      if (matchedPersonId) {
        facesStore.assignPerson(faceId, matchedPersonId);
        const person = peopleStore.get(matchedPersonId);
        if (person && this.isFaceIndexed(faceId)) {
          if (!person.representativeFaceId || !this.isFaceIndexed(person.representativeFaceId)) {
            peopleStore.update(matchedPersonId, { representativeFaceId: faceId });
          }
        }
      }
    }

    this.scan.refreshPhotosInIndex([face.photoId]);
    this.invalidateFaceReviewCache();
    emit('photos:changed', null);
    return facesStore.get(faceId)!;
  }

  acceptSuggestedTags(payload: AcceptTagsPayload): PhotoMetadata {
    const photo = this.deps.index.get(payload.photoId);
    if (!photo) throw new Error('Photo not found');
    const existing = this.deps.metadataStore.get(payload.photoId) ?? {};
    const currentTags = existing.tags ?? [];
    const merged = [...new Set([...currentTags, ...payload.tags.map((t) => t.trim()).filter(Boolean)])];
    const result = this.scan.updatePhotoMetadata(payload.photoId, { tags: merged });
    this.tagReviewCache = null;
    return result;
  }

  private buildTagReviewDelta(
    tag: string,
    beforeGroup: TagReviewGroup,
    affectedPhotoIds?: string[],
  ): ReviewDeltaEvent | null {
    const tags = this.getTagReviewGroups(true);
    const faceItems = this.getReviewItemsForPatch() ?? [];
    const placeholderCount = countPlaceholders();
    const prevUnassigned =
      this.faceReviewCache?.stats.unassignedFaces ??
      this.countReviewEligibleFaces(
        this.getReviewFacesLoadOptions(normalizeAiSettings(this.deps.settings.get().ai)),
      );

    let tagPatches: TagReviewGroup[] | undefined;
    let removedTagIds: string[] | undefined;

    if (!affectedPhotoIds || affectedPhotoIds.length === 0) {
      removedTagIds = [tag];
    } else {
      const remaining = beforeGroup.photoIds.filter((id) => !affectedPhotoIds.includes(id));
      if (remaining.length === 0) {
        removedTagIds = [tag];
      } else {
        tagPatches = [
          {
            ...beforeGroup,
            photoIds: remaining,
            photoCount: remaining.length,
          },
        ];
      }
    }

    const stats = recomputeReviewStats(prevUnassigned, faceItems, tags, placeholderCount);
    const faceReviewCount = faceItems.length;
    const tagReviewCount = tags.length;

    return {
      faces: [],
      removedIds: [],
      stats,
      badgeCount: faceReviewCount + tagReviewCount,
      faceReviewCount,
      tagReviewCount,
      ...(tagPatches ? { tagPatches } : {}),
      ...(removedTagIds ? { removedTagIds } : {}),
    };
  }

  reconcileFacePersonAssignmentsOnStartup(): void {
    const photoIds = this.reconcileFacePersonAssignments();
    if (photoIds.length > 0) {
      this.scan.refreshPhotosInIndex(new Set(photoIds));
    }
  }

  private reconcileFacePersonAssignments(): string[] {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const validPersonIds = new Set(peopleStore.getAll().map((p) => p.id));
    return facesStore.clearOrphanPersonIds(validPersonIds);
  }

  private async runPostAnalysisAutoAssignSweep(): Promise<number> {
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    if (!ai.faceAutoAssignEnabled || ai.faceTier === 'cloud') return 0;

    const facesStore = getFacesStore();
    const peopleStore = getPeopleStore();
    const embeddingVersion = getExpectedEmbeddingVersion(ai);
    const matchOptions = getAutoAssignMatchOptionsFromSettings(ai);
    const reviewLoadOptions = this.getReviewFacesLoadOptions(ai);
    const allFaces = this.loadReviewEligibleFaces(reviewLoadOptions);
    const isEligible = (face: FaceRecord) => isFaceEligibleForReview(face, () => true);

    const assignments = collectAutoAssignMatches(
      allFaces,
      (length) =>
        buildAutoAssignProfiles(
          peopleStore,
          { forEmbeddingVersion: embeddingVersion, queryEmbeddingLength: length },
          facesStore,
        ),
      matchOptions,
      isEligible,
    );

    let assigned = 0;
    const photoIds = new Set<string>();
    for (const [personId, faceIds] of assignments) {
      const { faces, photoIds: batchPhotoIds } = facesStore.assignPersonBatch(faceIds, personId);
      assigned += faces.length;
      for (const id of batchPhotoIds) photoIds.add(id);

      const person = peopleStore.get(personId);
      if (person) {
        const repCandidate = faces.find((f) => this.isFaceIndexed(f.id))?.id;
        if (
          repCandidate &&
          (!person.representativeFaceId || !this.isFaceIndexed(person.representativeFaceId))
        ) {
          peopleStore.update(personId, { representativeFaceId: repCandidate });
          persistPersonAvatarFromRepresentativeFace(personId, repCandidate);
        }
      }
    }

    for (const photoId of this.reconcileFacePersonAssignments()) {
      photoIds.add(photoId);
    }
    if (photoIds.size > 0) {
      this.scan.refreshPhotosInIndex(photoIds);
      this.invalidateFaceReviewCache();
      this.deps.emit('photos:changed', null);
    }

    return assigned;
  }

  private schedulePostAnalysisClustering(): void {
    const { settings, emit } = this.deps;
    const ai = { ...DEFAULT_AI_SETTINGS, ...settings.get().ai };
    if (!ai.facePlaceholderAutoCreate) return;

    const matchOptions = getMatchOptionsFromSettings(ai);
    setImmediate(() => {
      void (async () => {
        try {
          await assignPlaceholderPersonsForUnknownClusters(getFacesStore(), getPeopleStore(), {
            clusterThreshold: getClusterThresholdFromSettings(ai),
            matchOptions,
          });
        } finally {
          this.scheduleReviewQueueRebuild();
          emit('photos:changed', null);
        }
      })();
    });
  }

  private applyAssignmentFeedback(
    assignedFaceIds: string[],
    options: { personId?: string; unassign?: boolean },
  ): ReviewDeltaEvent | null {
    if (options.unassign || assignedFaceIds.length === 0) {
      this.scheduleReviewQueueRebuild();
      return null;
    }

    return this.patchReviewQueueRemovingFaces(assignedFaceIds, {
      spawnSingletons: false,
      scheduleRebuild: 'never',
      personId: options.personId,
    });
  }

  private getReviewItemsForPatch(): FaceReviewItem[] | null {
    if (this.faceReviewCache) {
      return this.faceReviewCache.faces;
    }
    if (this.faceReviewPartialCache.size > 0) {
      return this.sanitizeFaceReviewItems(
        [...this.faceReviewPartialCache.values()].sort(
          (a, b) => b.faceIds.length - a.faceIds.length,
        ),
      );
    }
    return null;
  }

  private applyReviewPatchToCaches(
    patch: PatchReviewResult,
    tags: TagReviewGroup[],
    stats: UnifiedReviewQueue['stats'],
  ): void {
    if (this.faceReviewCache) {
      this.faceReviewCache = {
        faces: patch.items,
        tags,
        stats,
        partial: false,
      };
      return;
    }

    this.faceReviewPartialCache.clear();
    for (const item of patch.items) {
      this.faceReviewPartialCache.set(item.id, item);
    }
  }

  private patchReviewQueueRemovingFaces(
    removedFaceIds: string[],
    options: {
      spawnSingletons?: boolean;
      scheduleRebuild?: 'never' | 'debounced' | 'on-partial';
      personId?: string;
    } = {},
  ): ReviewDeltaEvent | null {
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    if (ai.faceTier === 'cloud') {
      this.ensureReviewQueueWarm();
      return null;
    }

    const sourceItems = this.getReviewItemsForPatch();
    if (!sourceItems) {
      this.ensureReviewQueueWarm();
      return null;
    }

    const facesStore = getFacesStore();
    const peopleStore = getPeopleStore();
    const confirmedPeople = peopleStore.getAll().filter((p) => !p.isPlaceholder);
    const embeddingVersion = getExpectedEmbeddingVersion(ai);
    const matchOptions = getMatchOptionsFromSettings(ai);
    const faceLookup = batchGetFacesForReview([
      ...new Set(sourceItems.flatMap((item) => [...item.faceIds, ...item.sampleFaceIds])),
      ...removedFaceIds,
    ]);

    const affectedPersonIds: string[] = [];
    if (options.personId) {
      const person = peopleStore.get(options.personId);
      if (person && !person.isPlaceholder) {
        affectedPersonIds.push(options.personId);
      }
    }

    if (this.cachedPersonProfiles === null) {
      this.cachedPersonProfiles = this.getOrBuildPersonProfiles();
    } else if (affectedPersonIds.length > 0) {
      const facesForProfiles = affectedPersonIds.flatMap((id) => facesStore.getByPerson(id));
      this.cachedPersonProfiles = updatePersonProfiles(
        this.cachedPersonProfiles,
        affectedPersonIds,
        facesForProfiles,
        confirmedPeople,
        embeddingVersion,
      );
    }

    const patch = patchReviewItemsAfterAssignment(
      sourceItems,
      new Set(removedFaceIds),
      (id) => faceLookup.get(id) ?? facesStore.get(id),
      this.cachedPersonProfiles,
      matchOptions,
      (faceIds, preferredId) => this.pickIndexedFaceIds(faceIds, preferredId),
      { spawnSingletons: options.spawnSingletons ?? false },
    );

    const tags = this.getTagReviewGroups();
    const placeholderCount = countPlaceholders();
    const prevUnassigned =
      this.faceReviewCache?.stats.unassignedFaces ??
      this.countReviewEligibleFaces(
        this.getReviewFacesLoadOptions(normalizeAiSettings(this.deps.settings.get().ai)),
      );
    const stats = recomputeReviewStats(
      Math.max(0, prevUnassigned - removedFaceIds.length),
      patch.items,
      tags,
      placeholderCount,
    );

    this.applyReviewPatchToCaches(patch, tags, stats);

    if (this.faceReviewBuildPromise) {
      this.reviewBuildGeneration++;
    }

    if (options.scheduleRebuild === 'never' && this.reviewRebuildDebounceTimer) {
      clearTimeout(this.reviewRebuildDebounceTimer);
      this.reviewRebuildDebounceTimer = null;
    }

    for (const faceId of removedFaceIds) {
      this.faceIndexedCache.delete(faceId);
    }

    const delta: ReviewDeltaEvent = {
      faces: patch.items,
      removedIds: patch.removedIds,
      stats,
      badgeCount: patch.items.length + tags.length,
      faceReviewCount: patch.items.length,
      tagReviewCount: tags.length,
    };

    this.deps.emit('ai:reviewDelta', delta);

    const scheduleMode = options.scheduleRebuild ?? 'on-partial';
    if (scheduleMode === 'debounced') {
      this.scheduleDebouncedReviewQueueRebuild();
    }
    // Successful incremental patch: client owns queue order; no debounced rebuild on assign.

    return delta;
  }

  private ensureReviewQueueWarm(): void {
    if (!this.faceReviewCache && !this.faceReviewBuildPromise) {
      this.scheduleReviewQueueRebuild();
    }
  }

  private scheduleDebouncedReviewQueueRebuild(delayMs = 1500): void {
    if (this.reviewRebuildDebounceTimer) {
      clearTimeout(this.reviewRebuildDebounceTimer);
    }
    this.reviewRebuildDebounceTimer = setTimeout(() => {
      this.reviewRebuildDebounceTimer = null;
      this.scheduleReviewQueueRebuild();
    }, delayMs);
  }

  schedulePhotoChangeReviewQueueRebuild(delayMs = 1500): void {
    this.scheduleDebouncedReviewQueueRebuild(delayMs);
  }

  private scheduleReviewQueueRebuild(): void {
    this.invalidateFaceReviewCache();
    setImmediate(() => {
      void this.getFaceReviewQueue().catch(() => undefined);
    });
  }

  invalidateCaches(): void {
    this.invalidateFaceReviewCache();
  }

  async repairOverlappingFaces(
    options: { iouThreshold?: number; photoIds?: string[] } = {},
  ): Promise<import('../ai/repairOverlappingFaces').RepairOverlappingFacesResult> {
    const { repairPhotosWithOverlappingFaces } = await import('../ai/repairOverlappingFaces');
    const result = await repairPhotosWithOverlappingFaces(
      this.deps,
      options,
      this.faceProviderContext(),
    );
    this.invalidateFaceReviewCache();
    this.deps.emit('photos:changed', null);
    return result;
  }

  private isFaceIndexed(faceId: string): boolean {
    const face = getFacesStore().get(faceId);
    return !!face && this.isPhotoIndexedCached(face.photoId);
  }

  private isPhotoIndexedCached(photoId: string): boolean {
    let cached = this.photoIndexedCache.get(photoId);
    if (cached === undefined) {
      cached = !!this.deps.index.get(photoId);
      this.photoIndexedCache.set(photoId, cached);
    }
    return cached;
  }

  invalidateFaceReviewCache(): void {
    if (this.reviewRebuildDebounceTimer) {
      clearTimeout(this.reviewRebuildDebounceTimer);
      this.reviewRebuildDebounceTimer = null;
    }
    this.faceReviewCache = null;
    this.faceReviewCacheKey = null;
    this.faceReviewBuildPromise = null;
    this.faceReviewBuildCacheKey = null;
    this.cachedPersonProfiles = null;
    this.faceReviewPartialCache.clear();
    this.faceReviewBuildProgress = null;
    this.faceIndexedCache.clear();
    this.photoIndexedCache.clear();
    this.tagReviewCache = null;
    this.reviewBuildGeneration++;
  }

  private sanitizedPartialFaceReviewCount(): number {
    if (this.faceReviewPartialCache.size === 0) return 0;
    return this.sanitizeFaceReviewItems(
      [...this.faceReviewPartialCache.values()].sort(
        (a, b) => b.faceIds.length - a.faceIds.length,
      ),
    ).length;
  }

  private sanitizeFaceReviewItems(
    items: FaceReviewItem[],
    faceLookup?: Map<string, FaceRecord>,
  ): FaceReviewItem[] {
    const lookup =
      faceLookup ??
      batchGetFacesForReview(
        [
          ...new Set(
            items.flatMap((item) => [...item.faceIds, ...item.sampleFaceIds]),
          ),
        ],
      );
    return items
      .map((item) => {
        const faceIds = item.faceIds.filter((id) => {
          const face = lookup.get(id);
          return !!face && isFaceEligibleForReview(face, (fid) => this.isFaceIndexedCached(fid));
        });
        const sampleFaceIds = item.sampleFaceIds.filter((id) => {
          const face = lookup.get(id);
          return !!face && isFaceEligibleForReview(face, (fid) => this.isFaceIndexedCached(fid));
        });
        const thumbs = sampleFaceIds.length > 0 ? sampleFaceIds : faceIds.slice(0, 6);
        if (faceIds.length === 0) return null;
        const photoIds = [...new Set(faceIds.map((id) => lookup.get(id)!.photoId))];
        const representativeFaceId =
          thumbs.find((id) => id === item.representativeFaceId) ?? thumbs[0] ?? faceIds[0]!;
        return {
          ...item,
          faceIds,
          photoIds,
          sampleFaceIds: thumbs,
          representativeFaceId,
        };
      })
      .filter((item): item is FaceReviewItem => item !== null);
  }

  private isFaceIndexedCached(faceId: string): boolean {
    let cached = this.faceIndexedCache.get(faceId);
    if (cached === undefined) {
      cached = this.isFaceIndexed(faceId);
      this.faceIndexedCache.set(faceId, cached);
    }
    return cached;
  }

  private pickIndexedFaceIds(faceIds: string[], preferredId?: string, limit = 6): string[] {
    const picked: string[] = [];
    const seen = new Set<string>();
    const tryAdd = (id?: string) => {
      if (!id || seen.has(id) || !this.isFaceIndexedCached(id)) return;
      seen.add(id);
      picked.push(id);
    };
    tryAdd(preferredId);
    for (const id of faceIds) {
      if (picked.length >= limit) break;
      tryAdd(id);
    }
    return picked;
  }
}
