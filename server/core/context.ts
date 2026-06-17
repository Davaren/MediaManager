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
  PersonExportResult,
  PhotosExportResult,
  PhotoAnalysisDetail,
  PhotoMetadata,
  PhotoMetadataUpdate,
  PhotosQueryOptions,
  Person,
  PersonWithStats,
  PersonDetail,
  UnifiedReviewQueue,
  ReviewPreviewOptions,
  AcceptTagsBatchPayload,
  DismissTagsBatchPayload,
  ClearPlaceholdersResult,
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
} from '../../src/shared/types';
import { normalizeAiSettings } from './ai/aiSettingsMigration';
import { runLibraryAssistantTurn, confirmAssistantAction } from './ai/libraryAssistant';
import { hasEdits } from './edits';
import { rotatePhoto as rotatePhotoCore } from './rotatePhoto';
import { getMetadataStore } from './metadata';
import { HashStore } from './hashStore';
import { PhotoIndex, SettingsStore } from './store';
import { PhoneBrowserService } from './backups/phone/service';
import { BackupPasswordStore } from './backupPasswordStore';
import type { SecretCrypto } from './secretCrypto';
import { AiService } from './services/AiService';
import { BackupService } from './services/BackupService';
import { MediaService } from './services/MediaService';
import { OrganizeService } from './services/OrganizeService';
import { QueryService } from './services/QueryService';
import { ScanService, collectLocationIdsToRemove } from './services/ScanService';
import { purgePhotoArtifacts } from './purgeArtifacts';
import { clearCacheCategories, getCacheStats } from './cacheManagement';
import type { MediaManagerDeps } from './services/deps';
import type { EventChannel, MediaFileResult, TrashItemFn } from './services/types';
import { createDefaultTrashItem } from './trashFile';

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

  constructor(options: MediaManagerOptions = {}) {
    const trashItem = options.trashItem ?? createDefaultTrashItem();
    const settings = new SettingsStore();
    const passwordStore = new BackupPasswordStore(options.secretCrypto);
    const hashStore = new HashStore();
    const metadataStore = getMetadataStore();
    const index = new PhotoIndex(
      hashStore,
      (id) => hasEdits(id),
      (id) => metadataStore.getForSummary(id),
    );
    const phoneBrowser = new PhoneBrowserService(index);

    this.deps = {
      settings,
      hashStore,
      index,
      metadataStore,
      trashItem,
      passwordStore,
      phoneBrowser,
      emit: (channel, payload) => this.emit(channel, payload),
    };

    this.scanService = new ScanService(this.deps);
    this.queryService = new QueryService(this.deps);
    this.organizeService = new OrganizeService(this.deps, this.scanService);
    this.mediaService = new MediaService(this.deps, this.scanService, this.organizeService);
    this.aiService = new AiService(this.deps, this.scanService);
    this.backupService = new BackupService(this.deps, this.scanService);

    this.scanService.setStartAnalysis((opts) => this.aiService.startAnalysis(opts));

    const backfilledDates = metadataStore.backfillMissingDateTaken(index.all());
    const locationPathById = new Map(
      this.deps.settings.get().locations.map((location) => [location.id, location.path]),
    );
    const correctedDates = metadataStore.backfillIncorrectDateTaken(index.all(), locationPathById);
    if (backfilledDates > 0 || correctedDates > 0) {
      this.queryService.invalidateCaches();
      this.emit('photos:changed', null);
    }

    this.scanService.purgeOrphanedPhotos();
    this.scanService.reconcileBackupSessionsOnStartup();
    this.scanService.rescanEmptyLocationsOnStartup();
    this.aiService.reconcileFacePersonAssignmentsOnStartup();
    this.aiService.warmReviewQueueOnStartup();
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
    return this.scanService.updateAiSettings(patch);
  }

  getCaptionProviderStatus() {
    return this.aiService.getCaptionProviderStatus();
  }

  getAgentProviderStatus() {
    return this.aiService.getAgentProviderStatus();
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

  addLocation(dir: string): Settings {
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

  getPhoto(id: string) {
    return this.scanService.getPhoto(id);
  }

  getPhotoMetadata(id: string): PhotoMetadata | null {
    return this.scanService.getPhotoMetadata(id);
  }

  updatePhotoMetadata(id: string, patch: PhotoMetadataUpdate): PhotoMetadata {
    const result = this.scanService.updatePhotoMetadata(id, patch);
    this.queryService.reindexPhoto(id);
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
    const snapshot = this.queryService.queryPhotosSnapshot({
      ...query,
      limit: undefined,
      offset: undefined,
    });
    if (snapshot.sortedIds.length === 0) {
      throw new Error('No photos match this query.');
    }
    return this.aiService.exportPhotos(
      snapshot.sortedIds,
      destDir,
      title ?? `${snapshot.sortedIds.length} photos`,
    );
  }

  clearAllPlaceholders(): ClearPlaceholdersResult {
    return this.aiService.clearAllPlaceholders();
  }

  getFaceReviewQueue(preview?: ReviewPreviewOptions): Promise<UnifiedReviewQueue> {
    return this.aiService.getFaceReviewQueue(preview);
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

  async createManualFace(photoId: string, box: FaceBox): Promise<FaceRecord> {
    return this.aiService.createManualFace(photoId, box);
  }

  deleteFace(faceId: string): void {
    this.aiService.deleteFace(faceId);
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

  getPhotoMessageLink(photoId: string): PhoneMessageLink | null {
    return this.backupService.getPhotoMessageLink(photoId);
  }

  async exportPhoneBackup(locationId: string, destDir: string): Promise<PhoneBackupExportResult> {
    return this.backupService.exportPhoneBackup(locationId, destDir);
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
