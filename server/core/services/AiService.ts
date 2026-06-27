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
  PhotoAnalysisDetail,
  PhotoSummary,
  ReviewPreviewOptions,
  ExcludeFacesFromReviewPayload,
  SkipFacesFromReviewPayload,
  DeleteFacesBatchPayload,
  IncludeFacesInReviewPayload,
  DismissTagsBatchPayload,
  ClearNsfwFlagPayload,
  ClearPlaceholdersResult,
  AutoAssignPassOptions,
  PhotosExportResult,
} from '../../../src/shared/types';
import { normalizeAiSettings } from '../ai/aiSettingsMigration';
import { listEditedPhotoIds } from '../edits';
import { getAnalysisStore } from '../ai/analysisStore';
import { getFacesStore } from '../ai/facesStore';
import { getPeopleStore, countPlaceholders } from '../ai/peopleStore';
import { toSummary } from '../photosQuery';
import { enrichSummary } from '../ai/queryFilter';
import { getPhotoIdsChangedSince, getAiRevision } from '../ai/aiRevision';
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
import { exportPhotosToFolder } from '../export/photosExport';
import type { MediaManagerDeps } from './deps';
import type { ScanService } from './ScanService';
import { AnalysisOrchestrator } from './AnalysisOrchestrator';
import { PersonService } from './PersonService';
import { ReviewQueueService } from './ReviewQueueService';

export class AiService {
  private analysisOrchestrator: AnalysisOrchestrator;
  private aiAnalysisCancelled = false;
  private aiAnalysisChain: Promise<unknown> = Promise.resolve();
  private analysisRunId = 0;
  private personService: PersonService;
  private reviewQueueService: ReviewQueueService;

  constructor(
    private deps: MediaManagerDeps,
    private scan: ScanService,
  ) {
    this.analysisOrchestrator = new AnalysisOrchestrator(deps, scan);
    this.reviewQueueService = new ReviewQueueService(deps, scan);
    this.personService = new PersonService(deps, scan, this.reviewQueueService, (id) =>
      this.getPhotoAnalysis(id),
    );
    this.reviewQueueService.bindPersonService(this.personService);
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
    referenceDeps?: import('../ai/generationReferenceResolve').GenerationReferenceJobDeps,
  ) {
    return startGenerationJob(request, normalizeAiSettings(this.deps.settings.get().ai), getPhotoFilePath, referenceDeps);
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
    this.reviewQueueService.resetTagReviewCache();
    this.analysisOrchestrator.cancel();
    const providerCtx = this.faceProviderContext();
    const runId = ++this.analysisRunId;
    this.aiAnalysisCancelled = false;
    const onProgress = (p: AiProgress) => this.emitAnalysisProgress(runId, p);
    const analysisResult = await this.analysisOrchestrator.start(options, onProgress, providerCtx);
    if (!this.aiAnalysisCancelled && analysisResult.analyzed > 0) {
      await this.reviewQueueService.afterPhotoAnalysis(analysisResult.analyzed, options);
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
    const { settings, emit } = this.deps;
    this.reviewQueueService.invalidateFaceReviewCache();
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
      await this.reviewQueueService.afterPhotoAnalysis(analysisResult.analyzed, { photoIds: [] });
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

  listPeopleBasic() { return this.personService.listPeopleBasic(); }
  listPeople() { return this.personService.listPeople(); }
  createPerson(name: string, representativeFaceId?: string) { return this.personService.createPerson(name, representativeFaceId); }
  listPersonFaces(personId: string) { return this.personService.listPersonFaces(personId); }
  getPersonDetail(personId: string) { return this.personService.getPersonDetail(personId); }
  exportPerson(personId: string, destDir: string) { return this.personService.exportPerson(personId, destDir); }
  updatePerson(personId: string, patch: PersonUpdatePatch) { return this.personService.updatePerson(personId, patch); }
  deletePerson(personId: string) { return this.personService.deletePerson(personId); }
  mergePeople(sourceId: string, targetId: string) { return this.personService.mergePeople(sourceId, targetId); }
  assignFace(faceId: string, patch: FaceAssignPatch) { return this.personService.assignFace(faceId, patch); }
  assignFacesBatch(payload: FaceAssignBatchPayload) { return this.personService.assignFacesBatch(payload); }
  getFaceMatchSuggestions(faceId: string) { return this.personService.getFaceMatchSuggestions(faceId); }
  reconcileFacePersonAssignmentsOnStartup() { return this.personService.reconcileFacePersonAssignmentsOnStartup(); }

  excludeFacesFromReviewCluster(payload: ExcludeFacesFromReviewPayload) { return this.reviewQueueService.excludeFacesFromReviewCluster(payload); }
  skipFacesFromReview(payload: SkipFacesFromReviewPayload) { return this.reviewQueueService.skipFacesFromReview(payload); }
  deleteFacesBatch(payload: DeleteFacesBatchPayload) { return this.reviewQueueService.deleteFacesBatch(payload); }
  includeFacesInReview(payload: IncludeFacesInReviewPayload) { return this.reviewQueueService.includeFacesInReview(payload); }
  getUnifiedReviewQueue(preview?: ReviewPreviewOptions) { return this.reviewQueueService.getUnifiedReviewQueue(preview); }
  getFaceReviewQueue(preview?: ReviewPreviewOptions) { return this.reviewQueueService.getFaceReviewQueue(preview); }
  getReviewQueueStats() { return this.reviewQueueService.getReviewQueueStats(); }
  settingsAffectReviewQueue(before: ReturnType<typeof normalizeAiSettings>, after: ReturnType<typeof normalizeAiSettings>) { return this.reviewQueueService.settingsAffectReviewQueue(before, after); }
  refreshFaceReviewQueue() { return this.reviewQueueService.refreshFaceReviewQueue(); }
  runAutoAssignPass(options?: AutoAssignPassOptions) { return this.reviewQueueService.runAutoAssignPass(options); }
  previewAutoAssignPass(options?: AutoAssignPassOptions) { return this.reviewQueueService.previewAutoAssignPass(options); }
  getTagReviewGroups(forceRefresh = false) { return this.reviewQueueService.getTagReviewGroups(forceRefresh); }
  acceptSuggestedTagsBatch(payload: AcceptTagsBatchPayload) { return this.reviewQueueService.acceptSuggestedTagsBatch(payload); }
  dismissSuggestedTagsBatch(payload: DismissTagsBatchPayload) { return this.reviewQueueService.dismissSuggestedTagsBatch(payload); }
  clearNsfwFlag(payload: ClearNsfwFlagPayload) { return this.reviewQueueService.clearNsfwFlag(payload); }
  resetAllNsfwFlags() { return this.reviewQueueService.resetAllNsfwFlags(); }
  createManualFace(photoId: string, box: FaceBox) { return this.reviewQueueService.createManualFace(photoId, box); }
  deleteFace(faceId: string) { return this.reviewQueueService.deleteFace(faceId); }
  updateFaceBox(faceId: string, box: FaceBox) { return this.reviewQueueService.updateFaceBox(faceId, box); }
  acceptSuggestedTags(payload: AcceptTagsPayload) { return this.reviewQueueService.acceptSuggestedTags(payload); }
  invalidateCaches() { return this.reviewQueueService.invalidateCaches(); }
  invalidateFaceReviewCache() { return this.reviewQueueService.invalidateFaceReviewCache(); }
  schedulePhotoChangeReviewQueueRebuild(delayMs = 1500) { return this.reviewQueueService.schedulePhotoChangeReviewQueueRebuild(delayMs); }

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
      this.personService.deletePerson(person.id);
    }
    return { deleted: placeholders.length, facesUnassigned };
  }

  getPlaceholderCount(): number {
    return countPlaceholders();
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
    this.reviewQueueService.invalidateFaceReviewCache();
    this.deps.emit('photos:changed', null);
    return result;
  }
}