import type {
  AcceptTagsPayload,
  AcceptTagsBatchPayload,
  AcceptTagsBatchResult,
  FaceBox,
  FaceRecord,
  PhotoMetadata,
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
  DismissTagsBatchPayload,
  DismissTagsBatchResult,
  ClearNsfwFlagPayload,
  AutoAssignPassOptions,
  AutoAssignPassPreview,
  AutoAssignPassResult,
  AutoAssignProgress,
} from '../../../src/shared/types';
import { DEFAULT_AI_SETTINGS } from '../../../src/shared/types';
import { normalizeAiSettings, getExpectedEmbeddingVersion } from '../ai/aiSettingsMigration';
import { useSqliteAnalysis } from '../library/storePlan';
import { resetAllNsfwFlagsInLibrary } from '../library/queryIndex';
import { getFacesStore, batchGetFacesForReview, reviewFacesLoadOptions } from '../ai/facesStore';
import type { ReviewFacesLoadOptions } from '../ai/reviewFacesLoad';
import { isFaceEligibleForReview } from '../ai/faceReviewEligibility';
import { collectAutoAssignMatches } from '../ai/autoAssignPass';
import { getPeopleStore, countPlaceholders } from '../ai/peopleStore';
import {
  assignPlaceholderPersonsForUnknownClusters,
  buildAutoAssignProfiles,
  buildPersonProfiles,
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
import { buildReviewQueueFacesAsync } from '../ai/reviewQueueBuild';
import {
  assignFacesToClusters,
  excludeFaceFromCluster,
  onFacesAssignedOrSkipped,
  onFacesDeleted,
  rebuildClustersForSettingsChange,
} from '../ai/faceClustering/faceClusterService';
import { deleteFaceCropForPhoto } from '../ai/faceCrop';
import { embedFaceRegion } from '../ai/faceAnalysis';
import { normalizeFaceBox, MIN_FACE_BOX_SIZE } from '../ai/faceBox';
import { resolvePhotoDiskPath } from '../backups/resolve';
import { resolveEffectivePhotoPath } from '../edits';
import { persistPersonAvatarFromRepresentativeFace } from '../ai/personAvatar';
import {
  clearNsfwFlagOnAnalysis,
  photoHasNsfwState,
  resetNsfwOnAnalysis,
  getAnalysisStore,
  NSFW_SUGGESTED_TAG,
  photoHasActiveNsfwFlag,
} from '../ai/analysisStore';
import type { MediaManagerDeps } from './deps';
import type { ScanService } from './ScanService';
import type { PersonService } from './PersonService';

export class ReviewQueueService {
  private faceReviewCache: UnifiedReviewQueue | null = null;
  private faceReviewCacheKey: string | null = null;
  private faceReviewBuildPromise: Promise<UnifiedReviewQueue> | null = null;
  private faceReviewBuildCacheKey: string | null = null;
  private reviewBuildGeneration = 0;
  private faceReviewPartialCache = new Map<string, FaceReviewItem>();
  private faceReviewBuildProgress: ClusterProgress | null = null;
  private faceIndexedCache = new Map<string, boolean>();
  private photoIndexedCache = new Map<string, boolean>();
  private reviewRebuildDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private tagReviewCache: { key: string; groups: TagReviewGroup[] } | null = null;
  private personService: PersonService | null = null;

  constructor(
    private deps: MediaManagerDeps,
    private scan: ScanService,
  ) {}

  bindPersonService(personService: PersonService): void {
    this.personService = personService;
  }

  private personProfiles(): PersonProfile[] {
    return this.personService?.getOrBuildPersonProfiles() ?? [];
  }

  private getActiveLocationIds(): string[] {
    return this.deps.settings.get().locations.map((location) => location.id);
  }

  invalidateCache(): void {
    this.invalidateFaceReviewCache();
  }

  excludeFacesFromReviewCluster(
    payload: ExcludeFacesFromReviewPayload,
  ): ExcludeFacesFromReviewResult {
    const { emit } = this.deps;
    const { faceIds } = payload;
    if (!faceIds.length) throw new Error('No faces specified.');

    const facesStore = getFacesStore();
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    const clusterOptions = {
      embeddingVersion: getExpectedEmbeddingVersion(ai),
      clusterThreshold: getClusterThresholdFromSettings(ai),
    };

    for (const faceId of faceIds) {
      const face = facesStore.get(faceId);
      if (!face) throw new Error(`Face not found: ${faceId}`);
      if (face.personId) throw new Error('Cannot exclude an assigned face from review.');
      excludeFaceFromCluster(faceId, clusterOptions);
    }

    const reviewDelta = this.patchReviewQueueRemovingFaces(faceIds, {
      spawnSingletons: true,
      scheduleRebuild: 'never',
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
    onFacesAssignedOrSkipped(faceIds);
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
      deleteFaceCropForPhoto(faceId, photoId);
      if (!facesStore.deleteFace(faceId)) throw new Error(`Face not found: ${faceId}`);
      photoIds.add(photoId);
    }

    onFacesDeleted(uniqueIds);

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
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    const includedFaces = faceIds
      .map((id) => facesStore.get(id))
      .filter((f): f is FaceRecord => !!f);
    assignFacesToClusters(includedFaces, {
      embeddingVersion: getExpectedEmbeddingVersion(ai),
      clusterThreshold: getClusterThresholdFromSettings(ai),
    });
    this.invalidateFaceReviewCache();
    this.scheduleReviewQueueRebuild();
    emit('photos:changed', null);
    return {};
  }

  getUnifiedReviewQueue(preview?: ReviewPreviewOptions): Promise<UnifiedReviewQueue> {
    return this.getFaceReviewQueue(preview);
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
    const changed =
      beforeThreshold !== afterThreshold ||
      beforeMatch.minScore !== afterMatch.minScore ||
      beforeMatch.minMargin !== afterMatch.minMargin ||
      getExpectedEmbeddingVersion(before) !== getExpectedEmbeddingVersion(after);

    if (
      changed &&
      (beforeThreshold !== afterThreshold ||
        getExpectedEmbeddingVersion(before) !== getExpectedEmbeddingVersion(after))
    ) {
      rebuildClustersForSettingsChange(this.getActiveLocationIds(), {
        clusterThreshold: afterThreshold,
        embeddingVersion: getExpectedEmbeddingVersion(after),
      });
    }

    return changed;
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
      onFacesAssignedOrSkipped(faceIds);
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
    const facesStore = getFacesStore();

    const tags = this.getTagReviewGroups();
    const unassignedFaces = reviewEligibleFaces.filter((f) =>

      isFaceEligibleForReview(f, () => true),
    ).length;
    const placeholderCount = countPlaceholders();

    if (!isPreview) {
      this.faceReviewPartialCache.clear();
      this.faceReviewBuildProgress = {
        phase: 'matching',
        done: 0,
        total: unassignedFaces,
        clustersReady: 0,
      };
      this.personService?.setCachedPersonProfiles(
        normalizedAi.faceTier === 'cloud'
          ? []
          : buildPersonProfiles(
              this.deps.repositories.facesStats.loadAssignedFaces(locationIds, embeddingVersion),
              confirmedPeople,
              embeddingVersion,
            ),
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

    const previewClusterFaces = isPreview
      ? facesStore.getReviewClusterCandidates(locationIds, reviewLoadOptions)
      : undefined;

    const faces = this.sanitizeFaceReviewItems(
      await buildReviewQueueFacesAsync(
        {
          locationIds,
          singletonFaces: [],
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
          previewClusterFaces,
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
      onFacesAssignedOrSkipped(faceIds);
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
            locationIds: this.getActiveLocationIds(),
            embeddingVersion: getExpectedEmbeddingVersion(ai),
          });
        } finally {
          this.scheduleReviewQueueRebuild();
          emit('photos:changed', null);
        }
      })();
    });
  }

  applyAssignmentFeedback(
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

  patchReviewQueueRemovingFaces(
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

    const personProfiles = this.personProfiles();
    if (this.personService?.getCachedPersonProfiles() === null) {
      this.personService?.setCachedPersonProfiles(this.personProfiles());
    } else if (affectedPersonIds.length > 0) {
      const facesForProfiles = affectedPersonIds.flatMap((id) => facesStore.getByPerson(id));
      this.personService?.setCachedPersonProfiles(
        updatePersonProfiles(
          personProfiles,
          affectedPersonIds,
          facesForProfiles,
          confirmedPeople,
          embeddingVersion,
        ),
      );
    }

    const patch = patchReviewItemsAfterAssignment(
      sourceItems,
      new Set(removedFaceIds),
      (id) => faceLookup.get(id) ?? facesStore.get(id),
      this.personProfiles(),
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

  scheduleDebouncedReviewQueueRebuild(delayMs = 1500): void {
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

    assignFacesToClusters([face], {
      embeddingVersion: getExpectedEmbeddingVersion(ai),
      clusterThreshold: getClusterThresholdFromSettings(ai),
    });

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

    deleteFaceCropForPhoto(faceId, face.photoId);
    if (!facesStore.deleteFace(faceId)) throw new Error('Face not found');
    onFacesDeleted([faceId]);

    this.updateAnalysisAfterFaceDeletes([faceId], new Set([face.photoId]));
    this.scan.refreshPhotosInIndex([face.photoId]);

    const reviewDelta = this.patchReviewQueueRemovingFaces([faceId], {
      spawnSingletons: false,
      scheduleRebuild: 'never',
    });
    emit('photos:changed', null);
    return { ...(reviewDelta ? { reviewDelta } : {}) };
  }

  updateAnalysisAfterFaceDeletes(deletedFaceIds: string[], photoIds: Set<string>): void {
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

    deleteFaceCropForPhoto(faceId, face.photoId, photo.locationId);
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

  resetTagReviewCache(): void {
    this.tagReviewCache = null;
  }

  async afterPhotoAnalysis(analyzed: number, options: import('../../../src/shared/types').AnalyzeOptions): Promise<void> {
    if (analyzed <= 0) return;
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    if (analyzed >= 10 && ai.faceAutoAssignEnabled && ai.faceTier !== 'cloud') {
      try {
        await this.runPostAnalysisAutoAssignSweep();
      } catch {
        /* best-effort accuracy pass */
      }
    }

    const targeted =
      options.photoIds !== undefined && options.photoIds.length > 0 && options.photoIds.length <= 12;
    if (targeted) {
      this.scheduleDebouncedReviewQueueRebuild(2500);
    } else {
      this.scheduleReviewQueueRebuild();
    }
    this.schedulePostAnalysisClustering();
  }

  isFaceIndexed(faceId: string): boolean {
    const face = getFacesStore().get(faceId);
    return !!face && this.isPhotoIndexedCached(face.photoId);
  }

  isPhotoIndexedCached(photoId: string): boolean {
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
    this.personService?.clearCachedPersonProfiles();
    this.faceReviewPartialCache.clear();
    this.faceReviewBuildProgress = null;
    this.faceIndexedCache.clear();
    this.photoIndexedCache.clear();
    this.tagReviewCache = null;
    this.reviewBuildGeneration++;
  }

  pickIndexedFaceIds(faceIds: string[], preferredId?: string, limit = 6): string[] {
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
      batchGetFacesForReview([
        ...new Set(items.flatMap((item) => [...item.faceIds, ...item.sampleFaceIds])),
      ]);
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

  private reconcileFacePersonAssignments(): string[] {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const validPersonIds = new Set(peopleStore.getAll().map((p) => p.id));
    return facesStore.clearOrphanPersonIds(validPersonIds);
  }
}
