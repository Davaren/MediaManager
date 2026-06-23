import type {
  AcceptTagsPayload,
  AiSettings,
  AiSyncResult,
  AnalyzeOptions,
  AnalyzeResult,
  DupeScanOptions,
  EditorSavePayload,
  ExportOptions,
  FaceAssignPatch,
  FaceAssignBatchPayload,
  FaceAssignBatchResult,
  ExcludeFacesFromReviewPayload,
  SkipFacesFromReviewPayload,
  DeleteFacesBatchPayload,
  IncludeFacesInReviewPayload,
  PersonMatchCandidate,
  PersonUpdatePatch,
  FaceBox,
  FaceRecord,
  FindSimilarOptions,
  ImageRepairOptions,
  ImageRepairResult,
  ImageStraightenOptions,
  ImageStraightenResult,
  StraightenPhotoResult,
  LocationStatus,
  LocationCounts,
  CleanupEmptyDirsOptions,
  OrganizeOptions,
  OrganizePlan,
  PhoneBrowserCapabilities,
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessageLink,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
  PhoneBackupExportResult,
  PhoneBackupExportOptions,
  PersonExportResult,
  PhotosExportResult,
  PhotoAnalysisDetail,
  PhotoMetadata,
  PhotoMetadataUpdate,
  PhotoRecord,
  MetadataEmbedPlan,
  MetadataEmbedResult,
  MetadataEmbedScope,
  EmbedPhotoMetadataResult,
  PhotosQueryOptions,
  Person,
  PersonWithStats,
  PersonDetail,
  UnifiedReviewQueue,
  ReviewPreviewOptions,
  AcceptTagsBatchPayload,
  DismissTagsBatchPayload,
  ClearNsfwFlagPayload,
  ClearPlaceholdersResult,
  AutoAssignPassOptions,
  AutoAssignPassPreview,
  AutoAssignPassResult,
  Settings,
  ThemePreference,
  TrashOptions,
  TrashResult,
  DownloadPhotosResult,
  CacheStats,
  ClearCacheRequest,
  ClearCacheResult,
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantConfirmRequest,
  AssistantConfirmResponse,
  AssistantVoiceSessionRequest,
  AssistantVoiceToolRequest,
} from '../../src/shared/types';
import { normalizeAiSettings } from './ai/aiSettingsMigration';
import { runLibraryAssistantTurn, confirmAssistantAction } from './ai/libraryAssistant';
import { buildVoiceSessionConfig } from './ai/voiceSession';
import { hasEdits } from './edits';
import { rotatePhoto as rotatePhotoCore } from './rotatePhoto';
import { getMetadataStore } from './metadata';
import { HashStore } from './hashStore';
import { createPhotoIndex } from './catalogStores';
import { whenCatalogReady, isCatalogMigrating } from './library/init';
import { initRepositories } from './repositories';
import { SettingsStore } from './store';
import {
  bypassStartupLocations,
  bypassStartupMetadata,
  bypassStartupPeople,
} from '../../src/shared/startupBypass';
import { bootMark, bootTimedSync } from '../../src/shared/bootLog';
import { PhoneBrowserService } from './backups/phone/service';
import { BackupPasswordStore } from './backupPasswordStore';
import type { SecretCrypto } from './secretCrypto';
import { AiService } from './services/AiService';
import { BackupService } from './services/BackupService';
import { MediaService } from './services/MediaService';
import { OrganizeService } from './services/OrganizeService';
import { QueryService } from './services/QueryService';
import { ScanService, collectLocationIdsToRemove } from './services/ScanService';
import { MetadataEmbedService } from './services/MetadataEmbedService';
import { GeoService } from './services/GeoService';
import { purgePhotoArtifacts } from './purgeArtifacts';
import { clearCacheCategories, getCacheStats } from './cacheManagement';
import type { MediaManagerDeps } from './services/deps';
import type { EventChannel, MediaFileResult, TrashItemFn } from './services/types';
import { createDefaultTrashItem } from './trashFile';
import * as fs from 'fs';
import { personAvatarPath } from './ai/personAvatar';
import { setPersonAvatarPhotoResolver } from './ai/personAvatarPhoto';
import { resolvePhotoDiskPath } from './backups/resolve';
import { resolveEffectivePhotoPath } from './edits';

export type { EventChannel, TrashItemFn, MediaFileResult };

export interface MediaManagerOptions {
  trashItem?: TrashItemFn;
  secretCrypto?: SecretCrypto;
}

export class MediaManagerContext {
  private listeners = new Map<EventChannel, Set<(payload: unknown) => void>>();
  private deps: MediaManagerDeps;
  private scanService: ScanService;
  private queryService: QueryService;
  private mediaService: MediaService;
  private aiService: AiService;
  private backupService: BackupService;
  private organizeService: OrganizeService;
  private metadataEmbedService: MetadataEmbedService;
  private geoService: GeoService;

  constructor(options: MediaManagerOptions = {}) {
    bootMark('context:constructor:start');
    const trashItem = options.trashItem ?? createDefaultTrashItem();
    bootMark('context:settings:start');
    const settings = new SettingsStore();
    bootMark('context:settings:done');
    const passwordStore = new BackupPasswordStore(options.secretCrypto);
    const hashStore = new HashStore();
    const metadataStore = getMetadataStore();
    bootMark('context:photo-index:start');
    const index = createPhotoIndex(
      hashStore,
      (id) => hasEdits(id),
      (id) => metadataStore.getForSummary(id),
    );
    bootMark('context:photo-index:done');
    const phoneBrowser = new PhoneBrowserService(index);

    this.deps = {
      settings,
      hashStore,
      index,
      metadataStore,
      repositories: null as unknown as import('./repositories').Repositories,
      trashItem,
      passwordStore,
      phoneBrowser,
      emit: (channel, payload) => this.emit(channel, payload),
    };

    bootMark('context:repositories:start');
    this.scanService = new ScanService(this.deps);
    this.queryService = new QueryService(this.deps);
    this.deps.repositories = initRepositories({
      index,
      metadataStore,
      getPlannerDeps: () => this.queryService.getPlannerDeps(),
    });
    bootMark('context:repositories:done');

    bootMark('context:services:start');
    this.organizeService = new OrganizeService(this.deps, this.scanService);
    this.metadataEmbedService = new MetadataEmbedService(
      this.deps,
      this.scanService,
      this.queryService,
    );
    this.mediaService = new MediaService(this.deps, this.scanService, this.organizeService);
    this.aiService = new AiService(this.deps, this.scanService);
    this.geoService = new GeoService(this.deps, this.queryService);
    setPersonAvatarPhotoResolver(async (photoId) => {
      const photo = this.deps.index.get(photoId);
      if (!photo || (photo.kind !== 'photo' && photo.kind !== 'video')) return null;
      const location = this.deps.settings.get().locations.find((l) => l.id === photo.locationId);
      try {
        const diskPath = await resolvePhotoDiskPath(photo, location);
        return {
          sourcePath: resolveEffectivePhotoPath(photoId, diskPath),
          photoId,
        };
      } catch {
        return null;
      }
    });
    this.backupService = new BackupService(this.deps, this.scanService);
    this.deps.scheduleReviewQueueRebuild = (delayMs) =>
      this.aiService.schedulePhotoChangeReviewQueueRebuild(delayMs);

    this.scanService.setStartAnalysis((opts) => this.aiService.startAnalysis(opts));

    bootMark('context:services:done');
    bootMark('context:constructor:done');
    setImmediate(() => this.runStartupMaintenance());

    // When the one-time catalog migration runs in the background, refresh the UI
    // once it finishes so the (initially empty) library populates.
    if (isCatalogMigrating()) {
      void whenCatalogReady().then(() => {
        this.queryService.invalidateCaches();
        this.emit('photos:changed', null);
      });
    }
  }

  /** Reports whether the first-run catalog migration is still running in the background. */
  getMigrationStatus(): { migrating: boolean } {
    return { migrating: isCatalogMigrating() };
  }

  private runStartupMaintenance(): void {
    // Catalog-dependent maintenance must not run against a half-migrated (or empty)
    // catalog, so wait for the background migration to finish first.
    void whenCatalogReady().then(() => this.runStartupMaintenanceTasks());
  }

  private runStartupMaintenanceTasks(): void {
    const { repositories } = this.deps;

    if (!bypassStartupMetadata()) {
      const locationPathById = new Map(
        this.deps.settings.get().locations.map((location) => [location.id, location.path]),
      );
      bootMark('maintenance:date-backfill:start');
      void this.runDeferredDateBackfill(locationPathById, repositories.metadata).finally(() =>
        bootMark('maintenance:date-backfill:done'),
      );
    } else {
      bootMark('maintenance:date-backfill:skipped');
    }

    if (!bypassStartupLocations()) {
      bootTimedSync('maintenance:purge-orphaned', () => this.scanService.purgeOrphanedPhotos());
      bootTimedSync('maintenance:reconcile-backups', () =>
        this.scanService.reconcileBackupSessionsOnStartup(),
      );
      bootTimedSync('maintenance:rescan-empty', () =>
        this.scanService.rescanEmptyLocationsOnStartup(),
      );
    } else {
      bootMark('maintenance:locations:skipped');
    }

    if (!bypassStartupPeople()) {
      bootTimedSync('maintenance:face-reconcile', () =>
        this.aiService.reconcileFacePersonAssignmentsOnStartup(),
      );
    } else {
      bootMark('maintenance:people:skipped');
    }
  }

  private async runDeferredDateBackfill(
    locationPathById: Map<string, string>,
    metadataStore: import('./repositories').MetadataRepository,
  ): Promise<void> {
    const DATE_BACKFILL_BATCH = 500;
    let backfilledDates = 0;
    let correctedDates = 0;
    for (const batch of metadataStore.iterBackfillCandidates('all', DATE_BACKFILL_BATCH)) {
      const photos = batch.map((row) => row.photo);
      backfilledDates += metadataStore.backfillMissingDateTaken(photos);
      correctedDates += metadataStore.backfillIncorrectDateTaken(photos, locationPathById);
    }
    if (backfilledDates > 0 || correctedDates > 0) {
      this.queryService.invalidateCaches();
      this.emit('photos:changed', null);
    }
  }

  on(channel: EventChannel, listener: (payload: unknown) => void): () => void {
    let set = this.listeners.get(channel);
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
    }
    set.add(listener);
    return () => set!.delete(listener);
  }

  private emit(channel: EventChannel, payload: unknown): void {
    const set = this.listeners.get(channel);
    if (!set) return;
    for (const listener of set) {
      listener(payload);
    }
  }

  getIndexedCount(): number {
    return this.scanService.getIndexedCount();
  }

  getRevision(): number {
    return this.scanService.getRevision();
  }

  flush(): void {
    this.scanService.flush();
  }

  getSettings(): Settings {
    return this.scanService.getSettings();
  }

  setTheme(theme: ThemePreference): Settings {
    return this.scanService.setTheme(theme);
  }

  updateAiSettings(patch: Partial<AiSettings>): Settings {
    const before = normalizeAiSettings(this.getSettings().ai);
    const settings = this.scanService.updateAiSettings(patch);
    const after = normalizeAiSettings(settings.ai);
    if (this.aiService.settingsAffectReviewQueue(before, after)) {
      this.aiService.invalidateFaceReviewCache();
    }
    return settings;
  }

  updateGeneralSettings(
    patch: Pick<
      Settings,
      'embedMetadataOnSave' | 'hideLivePhotoCompanions' | 'scanOnLoad' | 'preserveAppleOriginalsOnExport'
    >,
  ): Settings {
    return this.scanService.updateGeneralSettings(patch);
  }

  getCaptionProviderStatus() {
    return this.aiService.getCaptionProviderStatus();
  }

  getAgentProviderStatus(options?: import('./ai/providers/registry').ChatProviderStatusOptions) {
    return this.aiService.getAgentProviderStatus(options);
  }

  getAiCapabilityStatus(options?: import('./ai/providers/registry').ChatProviderStatusOptions) {
    return this.aiService.getAiCapabilityStatus(options);
  }

  getOllamaModels(baseUrl?: string) {
    return this.aiService.getOllamaModels(baseUrl);
  }

  synthesizeAssistantTts(text: string) {
    return this.aiService.synthesizeAssistantTts(text);
  }

  createAssistantVoiceSession(request: AssistantVoiceSessionRequest = {}) {
    const ai = normalizeAiSettings(this.getSettings().ai);
    const sessionConfig = buildVoiceSessionConfig(ai, this.assistantDeps(), request);
    return this.aiService.createAssistantVoiceSession(sessionConfig);
  }

  async runAssistantVoiceTool(body: AssistantVoiceToolRequest) {
    const ai = normalizeAiSettings(this.getSettings().ai);
    const { runDirectAgentTool } = await import('./ai/agentTools/loop');
    const deps = this.assistantDeps();
    const people = deps.listPeople();
    const locations = deps.getLocations();
    return runDirectAgentTool(
      {
        ai,
        deps,
        request: {
          messages: [],
          context: body.context,
          scopeLocationIds: body.scopeLocationIds,
          sessionState: body.sessionState,
        },
        userMessage: body.userMessage ?? '',
        session: body.sessionState,
        turn: {
          people,
          locations,
          scopeLocationIds: body.scopeLocationIds,
          screenContext: body.context,
        },
      },
      { tool: body.tool, args: body.args },
    );
  }

  async runAssistantChat(request: AssistantChatRequest): Promise<AssistantChatResponse> {
    const ai = normalizeAiSettings(this.getSettings().ai);
    return runLibraryAssistantTurn(request, ai, this.assistantDeps());
  }

  async confirmAssistantAction(
    request: AssistantConfirmRequest,
  ): Promise<AssistantConfirmResponse> {
    const ai = normalizeAiSettings(this.getSettings().ai);
    return confirmAssistantAction(request, ai, this.assistantDeps());
  }

  async saveAssistantGeneratedImage(
    request: import('../../src/shared/types').SaveAssistantGeneratedImageRequest,
  ): Promise<import('../../src/shared/types').SaveAssistantGeneratedImageResult> {
    const { downloadGeneratedImageBuffer, suggestGeneratedMediaFilename } = await import(
      './ai/saveGeneratedImage'
    );
    try {
      const kind = request.kind ?? 'image';
      const proxyMatch = request.url.match(/\/ai\/generate\/([^/]+)\/preview/);
      let buffer: Buffer;
      let mime: string;
      let ext: string;
      if (proxyMatch) {
        const preview = await this.aiService.getGenerationPreview(proxyMatch[1]!);
        buffer = preview.buffer;
        mime = preview.mimeType;
        const { extensionFromMime } = await import('./ai/saveGeneratedImage');
        ext = extensionFromMime(mime, kind);
      } else {
        const downloaded = await downloadGeneratedImageBuffer(request.url, kind);
        buffer = downloaded.buffer;
        mime = downloaded.mime;
        ext = downloaded.ext;
      }
      const filename = suggestGeneratedMediaFilename(request.prompt, ext, kind, {
        personName: request.subjectPersonName,
      });
      return {
        ok: true,
        filename,
        mimeType: mime,
        dataBase64: buffer.toString('base64'),
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  startGeneration(request: import('../../src/shared/types').StartGenerationRequest) {
    let req = request;
    if (!req.subject?.trim()) {
      req = { ...req, subject: req.prompt };
    }
    if (req.personId && !req.subjectPersonName) {
      const person = this.listPeople().find((p) => p.id === req.personId);
      if (person) {
        req = { ...req, subjectPersonName: person.name };
      }
    }
    return this.aiService.startGeneration(
      req,
      (id) => this.getPhoto(id)?.path ?? null,
      this.generationReferenceDeps(),
    );
  }

  private generationReferenceDeps(): import('./ai/generationReferenceResolve').GenerationReferenceJobDeps {
    return {
      getPhotoFilePath: (id) => this.getPhoto(id)?.path ?? null,
      listPeople: () => this.listPeople(),
      getPersonAvatarPath: (personId) => {
        const p = personAvatarPath(personId);
        try {
          return fs.existsSync(p) ? p : null;
        } catch {
          return null;
        }
      },
      queryPhotos: (options) => this.queryService.queryPhotos(options),
    };
  }

  getGenerationStatus(jobId: string) {
    return this.aiService.getGenerationStatus(jobId);
  }

  async getGenerationPreview(jobId: string) {
    return this.aiService.getGenerationPreview(jobId);
  }

  private assistantDeps() {
    return {
      queryPhotosCount: (options: PhotosQueryOptions) => this.queryService.queryPhotosCount(options),
      queryPhotos: (options: PhotosQueryOptions) => this.queryService.queryPhotos(options),
      listPeople: () => this.listPeople(),
      getLocations: () => this.getSettings().locations,
      findSimilar: (photoId: string, options?: FindSimilarOptions) =>
        this.findSimilar(photoId, options),
      getPhotoAnalysis: (photoId: string) => this.getPhotoAnalysis(photoId),
      getPhotoMetadata: (photoId: string) => this.getPhotoMetadata(photoId),
      getPhotoFilePath: (photoId: string) => this.getPhoto(photoId)?.path ?? null,
      getPersonAvatarPath: (personId: string) => {
        const p = personAvatarPath(personId);
        try {
          return fs.existsSync(p) ? p : null;
        } catch {
          return null;
        }
      },
      planOrganize: (options: OrganizeOptions) => this.planOrganize(options),
      applyOrganize: (plan: OrganizePlan) => this.applyOrganize(plan),
      scanDupes: (options: DupeScanOptions) => this.scanDupes(options),
      startAnalysis: (options: AnalyzeOptions) => this.startAnalysis(options),
    };
  }

  getHardwareProfile() {
    return this.aiService.getHardwareProfile();
  }

  getModelInstallStatus() {
    return this.aiService.getModelInstallStatus();
  }

  getCloudFaceStatus() {
    return this.aiService.getCloudFaceStatus();
  }

  downloadEnhancedModels() {
    return this.aiService.downloadEnhancedModels();
  }

  downloadNsfwModel() {
    return this.aiService.downloadNsfwModel();
  }

  downloadEmbeddedChatModel(isMobile = false) {
    return this.aiService.downloadEmbeddedChatModel(isMobile);
  }

  addLocation(dir: string): Promise<Settings> {
    return this.scanService.addLocation(dir);
  }

  addBackupLocation(dir: string): Settings {
    return this.scanService.addBackupLocation(dir);
  }

  async autoUnlockSavedBackups(): Promise<Settings> {
    return this.scanService.autoUnlockSavedBackups();
  }

  async unlockLocation(
    id: string,
    password: string,
    rememberPassword = false,
  ): Promise<Settings> {
    return this.scanService.unlockLocation(id, password, rememberPassword);
  }

  hasSavedBackupPassword(id: string): boolean {
    return this.scanService.hasSavedBackupPassword(id);
  }

  getLocationStatus(id: string): LocationStatus | null {
    return this.scanService.getLocationStatus(id);
  }

  getLocationCounts(): LocationCounts {
    return this.scanService.getLocationCounts();
  }

  isReadOnlyLocationId(id: string): boolean {
    return this.scanService.isReadOnlyLocationId(id);
  }

  renameLocation(id: string, label: string): Settings {
    return this.scanService.renameLocation(id, label);
  }

  removeLocation(id: string, options?: { purgeArtifacts?: boolean }): Settings {
    if (options?.purgeArtifacts) {
      const locations = this.deps.settings.get().locations;
      for (const removeId of collectLocationIdsToRemove(id, locations)) {
        for (const photoId of this.deps.index.getIdsByLocation(removeId)) {
          purgePhotoArtifacts(photoId, this.deps.metadataStore);
        }
      }
    }
    const updated = this.scanService.removeLocation(id, options);
    this.aiService.invalidateCaches();
    return updated;
  }

  rescanLocation(id: string): void {
    this.scanService.rescanLocation(id);
  }

  cancelLocationScan(id: string): void {
    this.scanService.cancelLocationScan(id);
  }

  rescanAllLocations(): void {
    this.scanService.rescanAllLocations();
  }

  queryPhotos(options: PhotosQueryOptions) {
    return this.queryService.queryPhotos(options);
  }

  queryPhotosSnapshot(options: PhotosQueryOptions) {
    return this.queryService.queryPhotosSnapshot(options);
  }

  queryPhotosBootstrap(options: PhotosQueryOptions) {
    return this.queryService.queryPhotosBootstrap(options);
  }

  queryPhotoIndices(options: PhotosQueryOptions, photoIds: string[]) {
    return this.queryService.queryPhotoIndices(options, photoIds);
  }

  listGeoPlaces(options?: { kind?: 'country' | 'city'; limit?: number }) {
    return this.geoService.listPlaces(options);
  }

  searchGeoPlaces(query: string, limit?: number) {
    return this.geoService.searchPlaces(query, limit);
  }

  getGeoMapPoints(options: PhotosQueryOptions) {
    return this.geoService.getMapPoints(options);
  }

  startGeocodeJob() {
    return this.geoService.startGeocodeJob();
  }

  cancelGeocodeJob() {
    this.geoService.cancelGeocodeJob();
  }

  rerunGpsBackfill() {
    return this.geoService.rerunGpsBackfill();
  }

  updateGeoSettings(patch: Partial<import('../../src/shared/types').GeoSettings>) {
    return this.geoService.updateGeoSettings(patch);
  }

  getPhoto(id: string) {
    return this.scanService.getPhoto(id);
  }

  getPhotoMetadata(id: string): PhotoMetadata | null {
    return this.scanService.getPhotoMetadata(id);
  }

  async updatePhotoMetadata(id: string, patch: PhotoMetadataUpdate): Promise<PhotoMetadata> {
    const gpsTouched =
      patch.gpsLatitude !== undefined ||
      patch.gpsLongitude !== undefined ||
      patch.gpsCleared !== undefined;
    const result = this.scanService.updatePhotoMetadata(id, patch);
    if (this.deps.settings.get().embedMetadataOnSave) {
      const embed = await this.metadataEmbedService.embedPhotoMetadata(id);
      if (embed.status === 'failed') {
        throw new Error(embed.error ?? 'Could not embed metadata in file.');
      }
    }
    this.queryService.reindexPhoto(id);
    if (gpsTouched && this.deps.settings.get().geo?.geoGeocodingEnabled) {
      const { geocodePhotoIfEnabled } = await import('./geo/geocodeJob');
      void geocodePhotoIfEnabled(id, this.deps.settings.get().geo);
    }
    return result;
  }

  syncPhotos(sinceRevision: number) {
    return this.scanService.syncPhotos(sinceRevision);
  }

  async findSimilar(targetPhotoId: string, options?: FindSimilarOptions) {
    return this.queryService.findSimilar(targetPhotoId, options);
  }

  validateManagedFolder(picked: string): void {
    return this.organizeService.validateManagedFolder(picked);
  }

  async createFolder(parentDir: string, name: string): Promise<string> {
    return this.organizeService.createFolder(parentDir, name);
  }

  planMoveToFolder(photoIds: string[], destDir: string): OrganizePlan {
    return this.organizeService.planMoveToFolder(photoIds, destDir);
  }

  planOrganize(options: OrganizeOptions): OrganizePlan {
    return this.organizeService.planOrganize(options);
  }

  async applyOrganize(plan: OrganizePlan) {
    return this.organizeService.applyOrganize(plan);
  }

  async cleanupEmptyDirs(options: CleanupEmptyDirsOptions) {
    return this.organizeService.cleanupEmptyDirs(options);
  }

  async scanDupes(options: DupeScanOptions) {
    return this.organizeService.scanDupes(options);
  }

  cancelDupes(): void {
    this.organizeService.cancelDupes();
  }

  async repairImages(options: ImageRepairOptions = {}): Promise<ImageRepairResult> {
    return this.organizeService.repairImages(options);
  }

  cancelImageRepair(): void {
    this.organizeService.cancelImageRepair();
  }

  async straightenImages(options: ImageStraightenOptions = {}): Promise<ImageStraightenResult> {
    return this.organizeService.straightenImages(options);
  }

  cancelImageStraighten(): void {
    this.organizeService.cancelImageStraighten();
  }

  async straightenPhoto(photoId: string): Promise<StraightenPhotoResult> {
    return this.organizeService.straightenPhoto(photoId);
  }

  async restoreStraightenBackup(photoId: string): Promise<import('../../src/shared/types').RestoreStraightenResult> {
    return this.organizeService.restoreStraightenBackup(photoId);
  }

  async hasStraightenBackup(photoId: string): Promise<boolean> {
    return this.organizeService.hasStraightenBackup(photoId);
  }

  planEmbedMetadata(scope: MetadataEmbedScope): MetadataEmbedPlan {
    return this.metadataEmbedService.planEmbedMetadata(scope);
  }

  async embedPhotoMetadata(photoId: string): Promise<EmbedPhotoMetadataResult> {
    const item = await this.metadataEmbedService.embedPhotoMetadata(photoId);
    if (item.status === 'embedded') {
      this.deps.emit('photos:changed', null);
    }
    return {
      status: item.status,
      reason: item.reason,
      error: item.error,
    };
  }

  async embedPhotos(scope: MetadataEmbedScope): Promise<MetadataEmbedResult> {
    return this.metadataEmbedService.embedPhotosJob(scope);
  }

  cancelEmbedMetadata(): void {
    this.metadataEmbedService.cancelEmbedMetadata();
  }

  async startAnalysis(options: AnalyzeOptions = {}): Promise<AnalyzeResult> {
    return this.aiService.startAnalysis(options);
  }

  async repairOverlappingFaces(
    options: { iouThreshold?: number; photoIds?: string[] } = {},
  ): Promise<import('./ai/repairOverlappingFaces').RepairOverlappingFacesResult> {
    return this.aiService.repairOverlappingFaces(options);
  }

  cancelAnalysis(): void {
    this.aiService.cancelAnalysis();
  }

  async startReembedFaces(): Promise<AnalyzeResult> {
    return this.aiService.startReembedFaces();
  }

  syncAiData(sinceRevision: number): AiSyncResult {
    return this.aiService.syncAiData(sinceRevision);
  }

  getPhotoAnalysis(photoId: string): PhotoAnalysisDetail | null {
    return this.aiService.getPhotoAnalysis(photoId);
  }

  listPeopleBasic(): PersonWithStats[] {
    return this.aiService.listPeopleBasic();
  }

  listPeople(): PersonWithStats[] {
    return this.aiService.listPeople();
  }

  createPerson(name: string, representativeFaceId?: string) {
    return this.aiService.createPerson(name, representativeFaceId);
  }

  listPersonFaces(personId: string) {
    return this.aiService.listPersonFaces(personId);
  }

  updatePerson(personId: string, patch: PersonUpdatePatch) {
    return this.aiService.updatePerson(personId, patch);
  }

  deletePerson(personId: string): void {
    this.aiService.deletePerson(personId);
  }

  mergePeople(sourceId: string, targetId: string): Person {
    return this.aiService.mergePeople(sourceId, targetId);
  }

  assignFace(faceId: string, patch: FaceAssignPatch) {
    return this.aiService.assignFace(faceId, patch);
  }

  assignFacesBatch(payload: FaceAssignBatchPayload): FaceAssignBatchResult {
    return this.aiService.assignFacesBatch(payload);
  }

  excludeFacesFromReviewCluster(payload: ExcludeFacesFromReviewPayload) {
    return this.aiService.excludeFacesFromReviewCluster(payload);
  }

  skipFacesFromReview(payload: SkipFacesFromReviewPayload) {
    return this.aiService.skipFacesFromReview(payload);
  }

  deleteFacesBatch(payload: DeleteFacesBatchPayload) {
    return this.aiService.deleteFacesBatch(payload);
  }

  includeFacesInReview(payload: IncludeFacesInReviewPayload) {
    return this.aiService.includeFacesInReview(payload);
  }

  getFaceMatchSuggestions(faceId: string): PersonMatchCandidate[] {
    return this.aiService.getFaceMatchSuggestions(faceId);
  }

  getPersonDetail(personId: string): PersonDetail {
    return this.aiService.getPersonDetail(personId);
  }

  exportPerson(personId: string, destDir: string): Promise<PersonExportResult> {
    return this.aiService.exportPerson(personId, destDir);
  }

  exportPhotos(
    photoIds: string[],
    destDir: string,
    title?: string,
    highlightPersonId?: string,
  ): Promise<PhotosExportResult> {
    if (photoIds.length === 0) {
      throw new Error('No photos to export.');
    }
    return this.aiService.exportPhotos(
      photoIds,
      destDir,
      title ?? 'Library export',
      highlightPersonId,
    );
  }

  exportPhotosFromQuery(
    query: PhotosQueryOptions,
    destDir: string,
    title?: string,
  ): Promise<PhotosExportResult> {
    const photoIds = this.queryService.iterateQueryPhotoIds(query);
    if (photoIds.length === 0) {
      throw new Error('No photos match this query.');
    }
    return this.aiService.exportPhotos(
      photoIds,
      destDir,
      title ?? `${photoIds.length} photos`,
    );
  }

  clearAllPlaceholders(): ClearPlaceholdersResult {
    return this.aiService.clearAllPlaceholders();
  }

  getFaceReviewQueue(preview?: ReviewPreviewOptions): Promise<UnifiedReviewQueue> {
    return this.aiService.getFaceReviewQueue(preview);
  }

  refreshFaceReviewQueue(): Promise<UnifiedReviewQueue> {
    return this.aiService.refreshFaceReviewQueue();
  }

  previewAutoAssignPass(options?: AutoAssignPassOptions): AutoAssignPassPreview {
    return this.aiService.previewAutoAssignPass(options);
  }

  runAutoAssignPass(options?: AutoAssignPassOptions): Promise<AutoAssignPassResult> {
    return this.aiService.runAutoAssignPass(options);
  }

  getReviewQueueStats() {
    return this.aiService.getReviewQueueStats();
  }

  acceptSuggestedTagsBatch(payload: AcceptTagsBatchPayload) {
    return this.aiService.acceptSuggestedTagsBatch(payload);
  }

  dismissSuggestedTagsBatch(payload: DismissTagsBatchPayload) {
    return this.aiService.dismissSuggestedTagsBatch(payload);
  }

  clearNsfwFlag(payload: ClearNsfwFlagPayload) {
    return this.aiService.clearNsfwFlag(payload);
  }

  resetAllNsfwFlags() {
    return this.aiService.resetAllNsfwFlags();
  }

  async createManualFace(photoId: string, box: FaceBox): Promise<FaceRecord> {
    return this.aiService.createManualFace(photoId, box);
  }

  deleteFace(faceId: string) {
    return this.aiService.deleteFace(faceId);
  }

  async updateFaceBox(faceId: string, box: FaceBox): Promise<FaceRecord> {
    return this.aiService.updateFaceBox(faceId, box);
  }

  acceptSuggestedTags(payload: AcceptTagsPayload): PhotoMetadata {
    return this.aiService.acceptSuggestedTags(payload);
  }

  async trashPhotos(ids: string[], options?: TrashOptions): Promise<TrashResult> {
    return this.mediaService.trashPhotos(ids, options);
  }

  hasEdits(photoId: string): boolean {
    return this.mediaService.hasEdits(photoId);
  }

  getEditProject(photoId: string) {
    return this.mediaService.getEditProject(photoId);
  }

  saveEditProject(payload: EditorSavePayload): boolean {
    return this.mediaService.saveEditProject(payload);
  }

  revertEdits(photoId: string): boolean {
    return this.mediaService.revertEdits(photoId);
  }

  async rotatePhoto(photoId: string, direction: import('../../src/shared/types').RotateDirection): Promise<boolean> {
    const ok = await rotatePhotoCore(this.deps, this.scanService, photoId, direction);
    if (ok) this.aiService.invalidateCaches();
    return ok;
  }

  getEditBaseUrl(photoId: string): string {
    return this.mediaService.getEditBaseUrl(photoId);
  }

  async exportEditedImage(options: ExportOptions) {
    return this.mediaService.exportEditedImage(options);
  }

  async resolveThumbnail(id: string): Promise<MediaFileResult | null> {
    return this.mediaService.resolveThumbnail(id);
  }

  async resolveMedia(id: string): Promise<MediaFileResult | null> {
    return this.mediaService.resolveMedia(id);
  }

  async resolveMotion(id: string): Promise<MediaFileResult | null> {
    return this.mediaService.resolveMotion(id);
  }

  async resolveEditBase(id: string): Promise<MediaFileResult | null> {
    return this.mediaService.resolveEditBase(id);
  }

  async readEditBaseImage(photoId: string): Promise<string | null> {
    return this.mediaService.readEditBaseImage(photoId);
  }

  async readMediaImage(
    photoId: string,
  ): Promise<{ base64: string; contentType: string } | null> {
    return this.mediaService.readMediaImage(photoId);
  }

  async resolveFaceCrop(faceId: string): Promise<MediaFileResult | null> {
    return this.mediaService.resolveFaceCrop(faceId);
  }

  async resolvePersonAvatar(personId: string): Promise<MediaFileResult | null> {
    return this.mediaService.resolvePersonAvatar(personId);
  }

  async downloadBackupPhotos(photoIds: string[], destDir: string): Promise<DownloadPhotosResult> {
    return this.backupService.downloadBackupPhotos(photoIds, destDir);
  }

  async downloadBackupPhotoToPath(photoId: string, destFilePath: string): Promise<DownloadPhotosResult> {
    return this.backupService.downloadBackupPhotoToPath(photoId, destFilePath);
  }

  getPhotoDownloadName(id: string): string | null {
    return this.scanService.getPhotoDownloadName(id);
  }

  async getPhoneCapabilities(locationId: string): Promise<PhoneBrowserCapabilities> {
    return this.backupService.getPhoneCapabilities(locationId);
  }

  async getPhoneChats(locationId: string, search?: string): Promise<PhoneChatSummary[]> {
    return this.backupService.getPhoneChats(locationId, search);
  }

  async getPhoneMessages(locationId: string, query: PhoneMessagesQuery): Promise<PhoneMessagesResult> {
    return this.backupService.getPhoneMessages(locationId, query);
  }

  async getPhoneContacts(locationId: string, search?: string): Promise<PhoneContact[]> {
    return this.backupService.getPhoneContacts(locationId, search);
  }

  async getPhoneContactMedia(locationId: string, contactId: string) {
    return this.backupService.getPhoneContactMedia(locationId, contactId);
  }

  async resolveContactAvatar(locationId: string, contactId: string) {
    return this.backupService.resolveContactAvatar(locationId, contactId);
  }

  async getPhoneCalendarEvents(
    locationId: string,
    query: PhoneCalendarQuery,
  ): Promise<PhoneCalendarEvent[]> {
    return this.backupService.getPhoneCalendarEvents(locationId, query);
  }

  async getPhoneNotes(locationId: string, search?: string): Promise<PhoneNote[]> {
    return this.backupService.getPhoneNotes(locationId, search);
  }

  async getPhoneMail(locationId: string, search?: string): Promise<PhoneEmail[]> {
    return this.backupService.getPhoneMail(locationId, search);
  }

  async getPhoneBrowserHistory(locationId: string, search?: string) {
    return this.backupService.getPhoneBrowserHistory(locationId, search);
  }

  async getPhoneCalls(locationId: string, search?: string) {
    return this.backupService.getPhoneCalls(locationId, search);
  }

  async getPhoneVoicemail(locationId: string, search?: string) {
    return this.backupService.getPhoneVoicemail(locationId, search);
  }

  async getPhoneApps(locationId: string) {
    return this.backupService.getPhoneApps(locationId);
  }

  async getPhoneAppFiles(
    locationId: string,
    appId: string,
    pathPrefix?: string,
    opts?: { limit?: number; offset?: number },
  ) {
    return this.backupService.getPhoneAppFiles(locationId, appId, pathPrefix, opts);
  }

  async resolvePhoneAppFile(locationId: string, appId: string, relativePath: string) {
    return this.backupService.resolvePhoneAppFile(locationId, appId, relativePath);
  }

  async getPhoneAppChats(
    locationId: string,
    app: import('../../src/shared/types').PhoneAppReaderKind,
    search?: string,
  ) {
    return this.backupService.getPhoneAppChats(locationId, app, search);
  }

  async getPhoneAppMessages(
    locationId: string,
    app: import('../../src/shared/types').PhoneAppReaderKind,
    query: import('../../src/shared/types').PhoneAppMessagesQuery,
  ) {
    return this.backupService.getPhoneAppMessages(locationId, app, query);
  }

  async resolveVoicemailAudio(locationId: string, entryId: string) {
    return this.backupService.resolveVoicemailAudio(locationId, entryId);
  }

  getPhotoMessageLink(photoId: string): PhoneMessageLink | null {
    return this.backupService.getPhotoMessageLink(photoId);
  }

  async exportPhoneBackups(options: PhoneBackupExportOptions): Promise<PhoneBackupExportResult> {
    return this.backupService.exportPhoneBackups(options);
  }

  cancelPhoneBackupExport(): void {
    this.backupService.cancelPhoneBackupExport();
  }

  getCacheStats(): Promise<CacheStats> {
    return getCacheStats({
      locations: this.deps.settings.get().locations,
      index: this.deps.index,
    });
  }

  clearCache(request: ClearCacheRequest): Promise<ClearCacheResult> {
    return clearCacheCategories(
      request.categories,
      request.groups,
      {
        locations: this.deps.settings.get().locations,
        index: this.deps.index,
      },
      () => this.aiService.invalidateCaches(),
    );
  }
}
