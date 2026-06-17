import type {
  AcceptTagsPayload,
  AcceptTagsBatchPayload,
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
  DismissTagsBatchPayload,
  ClearPlaceholdersResult,
  PersonExportResult,
  PhotosExportResult,
} from '../../../src/shared/types';
import { DEFAULT_AI_SETTINGS, CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
import { normalizeAiSettings, getExpectedEmbeddingVersion } from '../ai/aiSettingsMigration';
import { listEditedPhotoIds, resolveEffectivePhotoPath } from '../edits';
import { resolvePhotoDiskPath } from '../backups/resolve';
import { getAnalysisStore } from '../ai/analysisStore';
import { getFacesStore } from '../ai/facesStore';
import { getPeopleStore } from '../ai/peopleStore';
import { enrichSummary } from '../ai/queryFilter';
import { getPhotoIdsChangedSince, getAiRevision } from '../ai/aiRevision';
import {
  assignPlaceholderPersonsForUnknownClusters,
  buildPersonProfiles,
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
} from '../ai/reviewQueueIncremental';
import { runReviewQueueFacesBuild } from '../ai/reviewQueueWorkerRunner';
import { deleteFaceCrop } from '../ai/faceCrop';
import {
  copyPersonAvatar,
  deletePersonAvatar,
  hasPersonAvatar,
  persistPersonAvatarFromRepresentativeFace,
} from '../ai/personAvatar';
import { embedFaceRegion } from '../ai/faceAnalysis';
import { normalizeFaceBox, MIN_FACE_BOX_SIZE } from '../ai/faceBox';
import { checkCaptionProviderStatus } from '../ai/visionCaption';
import { checkAgentLlmStatus } from '../ai/remoteLlmClient';
import { getAiProfileRecommendation } from '../ai/hardwareProfile';
import {
  checkCloudFaceStatus,
  getModelInstallStatus,
  type FaceProviderContext,
} from '../ai/faceProvider';
import { downloadAuraFaceModels } from '../ai/auraFaceDownload';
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
  private reviewBuildGeneration = 0;
  private faceReviewPartialCache = new Map<string, FaceReviewItem>();
  private faceReviewBuildProgress: ClusterProgress | null = null;
  private faceIndexedCache = new Map<string, boolean>();
  private cachedPersonProfiles: PersonProfile[] | null = null;
  private reviewRebuildDebounceTimer: ReturnType<typeof setTimeout> | null = null;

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

  getAgentProviderStatus() {
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    return checkAgentLlmStatus(ai);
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
    this.invalidateFaceReviewCache();
    const providerCtx = this.faceProviderContext();
    const runId = ++this.analysisRunId;
    this.aiAnalysisCancelled = false;
    const onProgress = (p: AiProgress) => this.emitAnalysisProgress(runId, p);
    const analysisResult = await this.analysisOrchestrator.start(options, onProgress, providerCtx);
    if (!this.aiAnalysisCancelled && analysisResult.analyzed > 0) {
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
      const photos = index.all();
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

  listPeople(): PersonWithStats[] {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const repUpdates: Array<{ id: string; representativeFaceId: string }> = [];
    const result = peopleStore.getAll().map((person) => {
      const faces = facesStore.getByPerson(person.id);
      const faceIds = faces.map((f) => f.id);
      if (person.representativeFaceId) {
        persistPersonAvatarFromRepresentativeFace(person.id, person.representativeFaceId);
      }
      const sampleFaceIds = this.pickIndexedFaceIds(faceIds, person.representativeFaceId);
      const thumbnailFaceId = sampleFaceIds[0] ?? person.representativeFaceId;
      if (
        thumbnailFaceId &&
        person.representativeFaceId &&
        thumbnailFaceId !== person.representativeFaceId &&
        !hasPersonAvatar(person.id)
      ) {
        repUpdates.push({ id: person.id, representativeFaceId: thumbnailFaceId });
      }
      const photoIds = new Set(
        faces.filter((f) => this.isFaceIndexedCached(f.id)).map((f) => f.photoId),
      );
      return {
        ...person,
        photoCount: photoIds.size,
        faceCount: faces.length,
        thumbnailFaceId,
        hasPersistedAvatar: hasPersonAvatar(person.id),
        sampleFaceIds,
      };
    });
    for (const update of repUpdates) {
      peopleStore.update(update.id, { representativeFaceId: update.representativeFaceId });
      persistPersonAvatarFromRepresentativeFace(update.id, update.representativeFaceId);
    }
    return result;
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
    const faceIds = facesStore.getByPerson(personId).map((f) => f.id);
    return {
      representativeFaceId: person.representativeFaceId,
      faceIds: this.pickIndexedFaceIds(faceIds, person.representativeFaceId, faceIds.length),
    };
  }

  getPersonDetail(personId: string): PersonDetail {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const person = peopleStore.get(personId);
    if (!person) throw new Error('Person not found.');

    const people = this.listPeople();
    const personWithStats = people.find((p) => p.id === personId);
    if (!personWithStats) throw new Error('Person not found.');

    const faces = facesStore
      .getByPerson(personId)
      .filter((f) => this.isFaceIndexedCached(f.id))
      .map((f) => ({ faceId: f.id, photoId: f.photoId }));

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
      { photoIds, destDir, collectionTitle, highlightPersonId },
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
    return getPeopleStore().getPlaceholders().length;
  }

  updatePerson(personId: string, patch: PersonUpdatePatch) {
    const { emit } = this.deps;
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const existing = peopleStore.get(personId);
    if (!existing) throw new Error('Person not found.');
    if (patch.representativeFaceId !== undefined) {
      const face = facesStore.get(patch.representativeFaceId);
      if (!face || face.personId !== personId) {
        throw new Error('Face does not belong to this person.');
      }
      const hasCrop =
        this.isFaceIndexed(patch.representativeFaceId) ||
        persistPersonAvatarFromRepresentativeFace(personId, patch.representativeFaceId);
      if (!hasCrop && !hasPersonAvatar(personId)) {
        throw new Error('Face thumbnail is not available.');
      }
    }
    const storePatch: Partial<Pick<Person, 'name' | 'representativeFaceId' | 'isPlaceholder'>> = {};
    if (patch.name !== undefined) storePatch.name = patch.name;
    if (patch.representativeFaceId !== undefined) {
      storePatch.representativeFaceId = patch.representativeFaceId;
    }
    if (patch.confirmPlaceholder || (patch.name !== undefined && existing.isPlaceholder)) {
      storePatch.isPlaceholder = false;
    }
    const updated = peopleStore.update(personId, storePatch);
    if (patch.representativeFaceId) {
      persistPersonAvatarFromRepresentativeFace(personId, patch.representativeFaceId);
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

    for (const faceId of faceIds) {
      if (!facesStore.get(faceId)) throw new Error(`Face not found: ${faceId}`);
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

    if (personId) {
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

    const affectedPhotoIds = new Set(photoIds);
    for (const photoId of this.reconcileFacePersonAssignments()) {
      affectedPhotoIds.add(photoId);
    }
    this.scan.refreshPhotosInIndex(affectedPhotoIds);
    const reviewDelta = this.applyAssignmentFeedback(faceIds, {
      personId,
      unassign: payload.personId === null,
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

  getUnifiedReviewQueue(preview?: ReviewPreviewOptions): Promise<UnifiedReviewQueue> {
    return this.getFaceReviewQueue(preview);
  }

  getReviewQueueStats(): ReviewQueueStats {
    const facesStore = getFacesStore();
    const peopleStore = getPeopleStore();
    const allFaces = facesStore.getAll();
    const unassignedFaces = allFaces.filter((f) => !f.personId && this.isFaceIndexedCached(f.id)).length;
    const placeholderCount = peopleStore.getPlaceholders().length;
    const tags = this.getTagReviewGroups();
    const tagReviewCount = tags.length;
    const pendingTags = tags.reduce((sum, g) => sum + g.photoCount, 0);

    if (this.faceReviewCache && !this.faceReviewBuildPromise) {
      const faceReviewCount = this.sanitizedCachedFaceReviewCount();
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

  warmReviewQueueOnStartup(): void {
    setImmediate(() => {
      void this.getFaceReviewQueue().catch(() => undefined);
    });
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
      return this.materializeCachedReviewQueue();
    }

    if (!preview && this.faceReviewBuildPromise) {
      if (this.faceReviewPartialCache.size > 0) {
        const facesStore = getFacesStore();
        const peopleStore = getPeopleStore();
        const allFaces = facesStore.getAll();
        const tags = this.getTagReviewGroups();
        const unassignedIndexed = allFaces.filter(
          (f) => !f.personId && this.isFaceIndexedCached(f.id),
        ).length;
        return this.buildPartialReviewQueue(
          tags,
          unassignedIndexed,
          peopleStore.getPlaceholders().length,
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

    this.faceReviewBuildPromise = buildPromise.finally(() => {
      if (this.faceReviewBuildPromise === buildPromise) {
        this.faceReviewBuildPromise = null;
      }
    });
    return this.faceReviewBuildPromise;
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
    const facesStore = getFacesStore();
    const peopleStore = getPeopleStore();
    const confirmedPeople = peopleStore.getAll().filter((p) => !p.isPlaceholder);
    const allFaces = facesStore.getAll();
    const indexedFaces = allFaces.filter((f) => this.isFaceIndexedCached(f.id));
    const indexedFaceIds = indexedFaces.map((f) => f.id);

    const tags = this.getTagReviewGroups();
    const unassignedFaces = indexedFaces.filter((f) => !f.personId).length;
    const placeholderCount = peopleStore.getPlaceholders().length;

    if (!isPreview) {
      this.faceReviewPartialCache.clear();
      this.faceReviewBuildProgress = null;
      this.cachedPersonProfiles =
        normalizedAi.faceTier === 'cloud'
          ? []
          : buildPersonProfiles(allFaces, confirmedPeople, embeddingVersion);
      const initialPayload: ClusterProgressEvent = {
        progress: {
          phase: 'clustering',
          done: 0,
          total: unassignedFaces,
          clustersReady: 0,
        },
        items: [],
        tags,
        partial: true,
      };
      this.faceReviewBuildProgress = initialPayload.progress;
      this.deps.emit('ai:clusterProgress', initialPayload);
    }

    const onBatch = !isPreview
      ? async (items: FaceReviewItem[], progress: ClusterProgress) => {
          if (generation !== this.reviewBuildGeneration) return;
          for (const item of items) {
            this.faceReviewPartialCache.set(item.id, item);
          }
          this.faceReviewBuildProgress = progress;
          const currentTags = this.getTagReviewGroups();
          const payload: ClusterProgressEvent = {
            progress,
            items: this.sanitizeFaceReviewItems(items),
            tags: currentTags,
            partial: progress.phase !== 'done',
          };
          this.deps.emit('ai:clusterProgress', payload);
        }
      : undefined;

    const faces = this.sanitizeFaceReviewItems(
      await runReviewQueueFacesBuild(
        {
          allFaces: indexedFaces,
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

  getTagReviewGroups() {
    const { index, metadataStore } = this.deps;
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

    return [...byTag.entries()]
      .map(([tag, { photoIds, scores }]) => ({
        tag,
        photoIds,
        photoCount: photoIds.length,
        avgConfidence:
          scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : undefined,
      }))
      .sort((a, b) => b.photoCount - a.photoCount);
  }

  acceptSuggestedTagsBatch(payload: AcceptTagsBatchPayload): { updated: number } {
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
    this.invalidateFaceReviewCache();
    this.deps.emit('photos:changed', null);
    return { updated };
  }

  dismissSuggestedTagsBatch(payload: DismissTagsBatchPayload): { updated: number } {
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
    this.invalidateFaceReviewCache();
    this.deps.emit('photos:changed', null);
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

  deleteFace(faceId: string): void {
    const { emit } = this.deps;
    const facesStore = getFacesStore();
    const face = facesStore.get(faceId);
    if (!face) throw new Error('Face not found');

    deleteFaceCrop(faceId);
    if (!facesStore.deleteFace(faceId)) throw new Error('Face not found');

    const analysisStore = getAnalysisStore();
    const analysis = analysisStore.get(face.photoId);
    if (analysis) {
      const faceIds = analysis.faceIds.filter((id) => id !== faceId);
      if (faceIds.length > 0) {
        analysisStore.upsert({ ...analysis, faceIds });
      } else {
        analysisStore.delete(face.photoId);
      }
    }

    this.scan.refreshPhotosInIndex([face.photoId]);
    this.invalidateFaceReviewCache();
    emit('photos:changed', null);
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
    this.invalidateFaceReviewCache();
    return result;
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
      scheduleRebuild: 'on-partial',
      personId: options.personId,
    });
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

    if (!this.faceReviewCache) {
      this.ensureReviewQueueWarm();
      return null;
    }

    const facesStore = getFacesStore();
    const peopleStore = getPeopleStore();
    const confirmedPeople = peopleStore.getAll().filter((p) => !p.isPlaceholder);
    const allFaces = facesStore.getAll();
    const embeddingVersion = getExpectedEmbeddingVersion(ai);
    const matchOptions = getMatchOptionsFromSettings(ai);

    const affectedPersonIds: string[] = [];
    if (options.personId) {
      const person = peopleStore.get(options.personId);
      if (person && !person.isPlaceholder) {
        affectedPersonIds.push(options.personId);
      }
    }

    if (this.cachedPersonProfiles === null) {
      this.cachedPersonProfiles = buildPersonProfiles(allFaces, confirmedPeople, embeddingVersion);
    } else if (affectedPersonIds.length > 0) {
      this.cachedPersonProfiles = updatePersonProfiles(
        this.cachedPersonProfiles,
        affectedPersonIds,
        allFaces,
        confirmedPeople,
        embeddingVersion,
      );
    }

    const patch = patchReviewItemsAfterAssignment(
      this.faceReviewCache.faces,
      new Set(removedFaceIds),
      (id) => facesStore.get(id),
      this.cachedPersonProfiles,
      matchOptions,
      (faceIds, preferredId) => this.pickIndexedFaceIds(faceIds, preferredId),
      { spawnSingletons: options.spawnSingletons ?? false },
    );

    const tags = this.getTagReviewGroups();
    const placeholderCount = peopleStore.getPlaceholders().length;
    const stats = recomputeReviewStats(
      allFaces,
      patch.items,
      tags,
      placeholderCount,
      (faceId) => this.isFaceIndexedCached(faceId),
    );

    this.faceReviewCache = {
      faces: patch.items,
      tags,
      stats,
      partial: false,
    };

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
    } else if (scheduleMode === 'on-partial' && patch.partialStructuralChange) {
      this.scheduleDebouncedReviewQueueRebuild();
    }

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
    return !!face && !!this.deps.index.get(face.photoId);
  }

  private invalidateFaceReviewCache(): void {
    if (this.reviewRebuildDebounceTimer) {
      clearTimeout(this.reviewRebuildDebounceTimer);
      this.reviewRebuildDebounceTimer = null;
    }
    this.faceReviewCache = null;
    this.faceReviewCacheKey = null;
    this.cachedPersonProfiles = null;
    this.faceReviewPartialCache.clear();
    this.faceReviewBuildProgress = null;
    this.faceIndexedCache.clear();
    this.reviewBuildGeneration++;
  }

  private materializeCachedReviewQueue(): UnifiedReviewQueue {
    const facesStore = getFacesStore();
    const peopleStore = getPeopleStore();
    const allFaces = facesStore.getAll();
    const tags = this.getTagReviewGroups();
    const faces = this.sanitizeFaceReviewItems(this.faceReviewCache!.faces);
    const placeholderCount = peopleStore.getPlaceholders().length;
    const stats = recomputeReviewStats(
      allFaces,
      faces,
      tags,
      placeholderCount,
      (faceId) => this.isFaceIndexedCached(faceId),
    );
    const queue: UnifiedReviewQueue = {
      faces,
      tags,
      stats,
      partial: false,
    };
    this.faceReviewCache = queue;
    return queue;
  }

  private sanitizedCachedFaceReviewCount(): number {
    if (!this.faceReviewCache) return 0;
    return this.sanitizeFaceReviewItems(this.faceReviewCache.faces).length;
  }

  private sanitizedPartialFaceReviewCount(): number {
    if (this.faceReviewPartialCache.size === 0) return 0;
    return this.sanitizeFaceReviewItems(
      [...this.faceReviewPartialCache.values()].sort(
        (a, b) => b.faceIds.length - a.faceIds.length,
      ),
    ).length;
  }

  private sanitizeFaceReviewItems(items: FaceReviewItem[]): FaceReviewItem[] {
    const facesStore = getFacesStore();
    return items
      .map((item) => {
        const faceIds = item.faceIds.filter((id) => {
          const face = facesStore.get(id);
          return !!face && !face.personId && this.isFaceIndexedCached(id);
        });
        const sampleFaceIds = item.sampleFaceIds.filter((id) => {
          const face = facesStore.get(id);
          return !!face && !face.personId && this.isFaceIndexedCached(id);
        });
        const thumbs = sampleFaceIds.length > 0 ? sampleFaceIds : faceIds.slice(0, 6);
        if (faceIds.length === 0) return null;
        const photoIds = [
          ...new Set(faceIds.map((id) => facesStore.get(id)!.photoId)),
        ];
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
