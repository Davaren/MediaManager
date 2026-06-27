import type {
  AcceptTagsPayload,
  AcceptTagsBatchPayload,
  AcceptTagsBatchResult,
  DismissTagsBatchPayload,
  DismissTagsBatchResult,
  ClearNsfwFlagPayload,
  ClearPlaceholdersResult,
  AutoAssignPassOptions,
  AutoAssignPassPreview,
  AutoAssignPassResult,
  AutoAssignProgress,
  CacheStats,
  ClearCacheRequest,
  ClearCacheResult,
  AiProgress,
  AiSettings,
  AiSyncResult,
  AnalyzeOptions,
  AnalyzeResult,
  DupeGroup,
  DupeProgress,
  DupeScanOptions,
  EditorLoadResult,
  EditorSavePayload,
  ExportOptions,
  ExportResult,
  FaceAssignPatch,
  FaceAssignBatchPayload,
  FaceAssignBatchResult,
  ExcludeFacesFromReviewPayload,
  ExcludeFacesFromReviewResult,
  SkipFacesFromReviewPayload,
  SkipFacesFromReviewResult,
  DeleteFacesBatchPayload,
  DeleteFacesBatchResult,
  IncludeFacesInReviewPayload,
  IncludeFacesInReviewResult,
  PersonMatchCandidate,
  FaceBox,
  PersonUpdatePatch,
  UnifiedReviewQueue,
  ReviewPreviewOptions,
  ReviewQueueStats,
  ReviewQueueReadyEvent,
  ReviewDeltaEvent,
  ClusterProgressEvent,
  FaceRecord,
  GeoMapPoint,
  GeoPlaceSummary,
  GeoSettings,
  FindSimilarOptions,
  FindSimilarResult,
  ImageRepairOptions,
  ImageRepairProgress,
  ImageRepairResult,
  ImageStraightenOptions,
  ImageStraightenProgress,
  ImageStraightenResult,
  RestoreStraightenResult,
  StraightenPhotoResult,
  OrganizeOptions,
  OrganizePlan,
  OrganizeProgress,
  OrganizeResult,
  CaptionProviderStatus,
  AgentProviderStatus,
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantConfirmRequest,
  AssistantConfirmResponse,
  CleanupEmptyDirsOptions,
  CleanupEmptyDirsResult,
  ModelInstallStatus,
  CloudFaceStatus,
  AiProfileRecommendation,
  Person,
  PersonDetail,
  PersonFacesSummary,
  PersonWithStats,
  PhotoAnalysisDetail,
  PhotoMetadata,
  PhotoMetadataUpdate,
  PhotoRecord,
  PhotosQueryOptions,
  PhotosQueryResult,
  PhotosSnapshotResult,
  PhotosSyncResult,
  ScanProgress,
  Settings,
  ThemePreference,
  TrashOptions,
  TrashResult,
  LocationStatus,
  LocationCounts,
  DownloadPhotosResult,
  PhoneBrowserCapabilities,
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneChatSummary,
  PhoneContact,
  PhoneContactMediaResult,
  PhoneEmail,
  PhoneMessageLink,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
  PhoneBrowserHistoryEntry,
  PhoneCallEntry,
  PhoneVoicemailEntry,
  PhoneBackupExportResult,
  PhoneBackupExportOptions,
  PhoneBackupExportProgress,
  PersonExportResult,
  PhotosExportResult,
  MetadataEmbedPlan,
  MetadataEmbedResult,
  MetadataEmbedScope,
  MetadataEmbedProgress,
  EmbedPhotoMetadataResult,
} from './types';

export interface MediaManagerApi {
  /** Resolves when settings IPC/HTTP is available (shell can paint). */
  isReady?(): Promise<void>;
  /** Resolves when the photo catalog backend is fully initialized. */
  isCatalogReady?(): Promise<void>;
  /** Notifies the backend that core renderer app-load milestones completed. */
  notifyAppLoadInteractive(): Promise<void>;
  getSettings(): Promise<Settings>;
  setTheme(theme: ThemePreference): Promise<Settings>;
  updateAiSettings(patch: Partial<AiSettings>): Promise<Settings>;
  updateGeneralSettings(
    patch: Pick<
      Settings,
      'embedMetadataOnSave' | 'hideLivePhotoCompanions' | 'hideNsfw' | 'scanOnLoad' | 'preserveAppleOriginalsOnExport'
    >,
  ): Promise<Settings>;
  getCacheStats(): Promise<CacheStats>;
  clearCache(request: ClearCacheRequest): Promise<ClearCacheResult>;

  addLocation(path?: string): Promise<Settings>;
  addBackupLocation(path?: string): Promise<Settings>;
  pickBackup(): Promise<string | null>;
  unlockLocation(id: string, password: string, rememberPassword?: boolean): Promise<Settings>;
  getLocationStatus(id: string): Promise<LocationStatus | null>;
  getLocationCounts(): Promise<LocationCounts>;
  renameLocation(id: string, label: string): Promise<Settings>;
  removeLocation(id: string, options?: { purgeArtifacts?: boolean }): Promise<Settings>;
  rescanLocation(id: string): Promise<void>;
  cancelLocationScan(id: string): Promise<void>;

  getPhoneCapabilities(locationId: string): Promise<PhoneBrowserCapabilities>;
  getPhoneChats(locationId: string, search?: string): Promise<PhoneChatSummary[]>;
  getPhoneMessages(locationId: string, query: PhoneMessagesQuery): Promise<PhoneMessagesResult>;
  getPhoneContacts(locationId: string, search?: string): Promise<PhoneContact[]>;
  getPhoneContactMedia(locationId: string, contactId: string): Promise<PhoneContactMediaResult>;
  getPhoneCalendarEvents(locationId: string, query?: PhoneCalendarQuery): Promise<PhoneCalendarEvent[]>;
  getPhoneNotes(locationId: string, search?: string): Promise<PhoneNote[]>;
  getPhoneMail(locationId: string, search?: string): Promise<PhoneEmail[]>;
  getPhoneBrowserHistory(locationId: string, search?: string): Promise<PhoneBrowserHistoryEntry[]>;
  getPhoneCalls(locationId: string, search?: string): Promise<PhoneCallEntry[]>;
  getPhoneVoicemail(locationId: string, search?: string): Promise<PhoneVoicemailEntry[]>;
  getPhoneApps(locationId: string): Promise<import('./types').PhoneAppSummary[]>;
  getPhoneAppFiles(
    locationId: string,
    appId: string,
    pathPrefix?: string,
    opts?: { limit?: number; offset?: number },
  ): Promise<import('./types').PhoneAppFilesResult>;
  getPhoneAppChats(
    locationId: string,
    app: import('./types').PhoneAppReaderKind,
    search?: string,
  ): Promise<import('./types').PhoneAppChatSummary[]>;
  getPhoneAppMessages(
    locationId: string,
    app: import('./types').PhoneAppReaderKind,
    query: import('./types').PhoneAppMessagesQuery,
  ): Promise<import('./types').PhoneAppMessagesResult>;
  getPhotoMessageLink(photoId: string): Promise<PhoneMessageLink | null>;
  downloadBackupPhotos(photoIds: string[], destDir?: string): Promise<DownloadPhotosResult>;
  exportPhoneBackups(options: PhoneBackupExportOptions): Promise<PhoneBackupExportResult>;
  cancelPhoneBackupExport(): Promise<void>;

  queryPhotos(options: PhotosQueryOptions): Promise<PhotosQueryResult>;
  queryPhotosSnapshot(options: PhotosQueryOptions): Promise<PhotosSnapshotResult>;
  queryPhotosBootstrap(options: PhotosQueryOptions): Promise<import('./types').PhotosBootstrapResult>;
  queryPhotoIndices(
    options: PhotosQueryOptions,
    photoIds: string[],
  ): Promise<import('./types').PhotosIndicesResult>;
  listGeoPlaces(options?: { kind?: 'country' | 'city'; limit?: number }): Promise<GeoPlaceSummary[]>;
  searchGeoPlaces(query: string, limit?: number): Promise<GeoPlaceSummary[]>;
  getGeoMapPoints(options: PhotosQueryOptions): Promise<GeoMapPoint[]>;
  startGeocodeJob(): Promise<unknown>;
  cancelGeocodeJob(): Promise<void>;
  rerunGpsBackfill(): Promise<{ processed: number }>;
  updateGeoSettings(patch: Partial<GeoSettings>): Promise<GeoSettings>;
  getPhoto(id: string): Promise<(PhotoRecord & { hasEdits?: boolean; metadata?: PhotoMetadata }) | null>;
  getPhotoMetadata(id: string): Promise<PhotoMetadata | null>;
  updatePhotoMetadata(id: string, patch: PhotoMetadataUpdate): Promise<PhotoMetadata>;
  embedPhotoMetadata(photoId: string): Promise<EmbedPhotoMetadataResult>;
  planEmbedMetadata(scope: MetadataEmbedScope): Promise<MetadataEmbedPlan>;
  embedPhotos(scope: MetadataEmbedScope): Promise<MetadataEmbedResult>;
  cancelEmbedMetadata(): Promise<void>;
  syncPhotos(sinceRevision: number): Promise<PhotosSyncResult>;
  syncAiData(sinceRevision: number): Promise<AiSyncResult>;
  revealPhoto(id: string): Promise<void>;
  openPhotoExternal(id: string): Promise<void>;
  findSimilar(photoId: string, options?: FindSimilarOptions): Promise<FindSimilarResult>;
  pickFolder(defaultPath?: string): Promise<string | null>;
  pickExportFolder(): Promise<string | null>;
  createFolder(parentDir: string, name: string): Promise<string>;
  planMoveToFolder(photoIds: string[], destDir: string): Promise<OrganizePlan>;

  planOrganize(options: OrganizeOptions): Promise<OrganizePlan>;
  applyOrganize(plan: OrganizePlan): Promise<OrganizeResult>;
  cleanupEmptyDirs(options: CleanupEmptyDirsOptions): Promise<CleanupEmptyDirsResult>;

  scanDupes(options: DupeScanOptions): Promise<DupeGroup[]>;
  cancelDupes(): Promise<void>;
  trashPhotos(ids: string[], options?: TrashOptions): Promise<TrashResult>;

  repairImages(options?: ImageRepairOptions): Promise<ImageRepairResult>;
  cancelImageRepair(): Promise<void>;

  straightenImages(options?: ImageStraightenOptions): Promise<ImageStraightenResult>;
  cancelImageStraighten(): Promise<void>;
  straightenPhoto(photoId: string): Promise<StraightenPhotoResult>;
  hasStraightenBackup(photoId: string): Promise<boolean>;
  restoreStraightenBackup(photoId: string): Promise<RestoreStraightenResult>;

  startAnalysis(options?: AnalyzeOptions): Promise<AnalyzeResult>;
  reembedFaces(): Promise<AnalyzeResult>;
  cancelAnalysis(): Promise<void>;
  getPhotoAnalysis(id: string): Promise<PhotoAnalysisDetail | null>;
  listPeopleBasic(): Promise<PersonWithStats[]>;
  listPeople(): Promise<PersonWithStats[]>;
  listPersonFaces(personId: string): Promise<PersonFacesSummary>;
  getPersonDetail(personId: string): Promise<PersonDetail>;
  exportPerson(personId: string, destDir?: string): Promise<PersonExportResult>;
  exportPhotos(photoIds: string[], destDir?: string, title?: string): Promise<PhotosExportResult>;
  exportPhotosFromQuery(
    query: PhotosQueryOptions,
    destDir?: string,
    title?: string,
  ): Promise<PhotosExportResult>;
  createPerson(name: string, representativeFaceId?: string): Promise<Person>;
  updatePerson(personId: string, patch: PersonUpdatePatch): Promise<Person>;
  deletePerson(personId: string): Promise<void>;
  mergePeople(sourceId: string, targetId: string): Promise<Person>;
  clearAllPlaceholders(): Promise<ClearPlaceholdersResult>;
  listCharacterReferenceSheets(
    personId: string,
  ): Promise<import('./characterSheet').PersonCharacterSheetManifest>;
  getCharacterReferenceSheet(
    personId: string,
    eraKey: import('./characterSheet').CharacterSheetEraKey,
  ): Promise<import('./characterSheet').PersonCharacterReferenceSheet | null>;
  buildCharacterReferenceSheet(
    personId: string,
    request: import('./characterSheet').CharacterSheetBuildRequest,
  ): Promise<
    | import('./characterSheet').CharacterSheetBuildResult
    | { error: string }
  >;
  setCharacterReferenceSheetActive(
    personId: string,
    eraKey: import('./characterSheet').CharacterSheetEraKey,
  ): Promise<import('./characterSheet').PersonCharacterSheetManifest>;
  renameCharacterReferenceSheetLabel(
    personId: string,
    eraKey: import('./characterSheet').CharacterSheetEraKey,
    label: string,
  ): Promise<import('./characterSheet').PersonCharacterSheetManifest>;
  assignCharacterReferenceSheetSlot(
    personId: string,
    eraKey: import('./characterSheet').CharacterSheetEraKey,
    slotKey: string,
    assign: import('./characterSheet').CharacterSheetSlotAssignRequest,
  ): Promise<
    | { sheet: import('./characterSheet').PersonCharacterReferenceSheet }
    | { error: string }
  >;
  deleteCharacterReferenceSheet(
    personId: string,
    eraKey: import('./characterSheet').CharacterSheetEraKey,
  ): Promise<import('./characterSheet').PersonCharacterSheetManifest>;
  normalizeCharacterReferenceSheet(
    personId: string,
    eraKey: import('./characterSheet').CharacterSheetEraKey,
    request: import('./characterSheet').CharacterSheetNormalizeRequest,
  ): Promise<import('./characterSheet').CharacterSheetNormalizeTaskResult | { error: string }>;
  getCharacterSheetNormalizeProgress(
    taskId: string,
  ): Promise<import('./characterSheet').CharacterSheetNormalizeProgress | null>;
  cancelCharacterSheetNormalize(taskId: string): Promise<boolean>;
  regenerateCharacterReferenceSheetSlot(
    personId: string,
    eraKey: import('./characterSheet').CharacterSheetEraKey,
    slotKey: string,
    normalization?: import('./characterSheet').CharacterSheetNormalizationOptions,
  ): Promise<
    | { sheet: import('./characterSheet').PersonCharacterReferenceSheet }
    | { error: string }
  >;
  exportCharacterReferenceSheet(
    personId: string,
    eraKey: import('./characterSheet').CharacterSheetEraKey,
    destPath: string,
  ): Promise<import('./characterSheet').CharacterSheetExportResult>;
  assignFace(faceId: string, patch: FaceAssignPatch): Promise<FaceRecord>;
  assignFacesBatch(payload: FaceAssignBatchPayload): Promise<FaceAssignBatchResult>;
  excludeFacesFromReviewCluster(
    payload: ExcludeFacesFromReviewPayload,
  ): Promise<ExcludeFacesFromReviewResult>;
  skipFacesFromReview(payload: SkipFacesFromReviewPayload): Promise<SkipFacesFromReviewResult>;
  deleteFacesBatch(payload: DeleteFacesBatchPayload): Promise<DeleteFacesBatchResult>;
  includeFacesInReview(payload: IncludeFacesInReviewPayload): Promise<IncludeFacesInReviewResult>;
  getFaceMatchSuggestions(faceId: string): Promise<PersonMatchCandidate[]>;
  createManualFace(photoId: string, box: FaceBox): Promise<FaceRecord>;
  deleteFace(faceId: string): Promise<{ reviewDelta?: ReviewDeltaEvent }>;
  updateFaceBox(faceId: string, box: FaceBox): Promise<FaceRecord>;
  getFaceReviewQueue(preview?: ReviewPreviewOptions): Promise<UnifiedReviewQueue>;
  refreshFaceReviewQueue(): Promise<UnifiedReviewQueue>;
  previewAutoAssignPass(options?: AutoAssignPassOptions): Promise<AutoAssignPassPreview>;
  runAutoAssignPass(options?: AutoAssignPassOptions): Promise<AutoAssignPassResult>;
  getReviewQueueStats(): Promise<ReviewQueueStats>;
  acceptSuggestedTags(payload: AcceptTagsPayload): Promise<PhotoMetadata>;
  acceptSuggestedTagsBatch(payload: AcceptTagsBatchPayload): Promise<AcceptTagsBatchResult>;
  dismissSuggestedTagsBatch(payload: DismissTagsBatchPayload): Promise<DismissTagsBatchResult>;
  clearNsfwFlag(payload: ClearNsfwFlagPayload): Promise<{ updated: number }>;
  getCaptionProviderStatus(): Promise<CaptionProviderStatus>;
  getAgentProviderStatus(options?: import('./types').AiStatusProbeOptions): Promise<AgentProviderStatus>;
  getAiCapabilityStatus(options?: import('./types').AiStatusProbeOptions): Promise<import('./types').AiCapabilityStatus>;
  getOllamaModels(baseUrl?: string): Promise<import('./types').OllamaModelsResult>;
  runAssistantChat(request: AssistantChatRequest): Promise<AssistantChatResponse>;
  confirmAssistantAction(request: AssistantConfirmRequest): Promise<AssistantConfirmResponse>;
  synthesizeAssistantTts(text: string): Promise<{ audioBase64: string; mimeType: string }>;
  createAssistantVoiceSession(
    request?: import('./types').AssistantVoiceSessionRequest,
  ): Promise<import('./types').AssistantVoiceSessionResponse>;
  runAssistantVoiceTool(
    payload: import('./types').AssistantVoiceToolRequest,
  ): Promise<AssistantChatResponse>;
  saveAssistantGeneratedImage(
    request: import('./types').SaveAssistantGeneratedImageRequest,
  ): Promise<import('./types').SaveAssistantGeneratedImageResult>;
  startGeneration(
    request: import('./types').StartGenerationRequest,
  ): Promise<import('./types').StartGenerationResult>;
  getGenerationStatus(jobId: string): Promise<import('./types').GenerationStatusResult>;
  getHardwareProfile(): Promise<AiProfileRecommendation>;
  getModelInstallStatus(): Promise<ModelInstallStatus>;
  getCloudFaceStatus(): Promise<CloudFaceStatus>;
  downloadEnhancedModels(): Promise<{ ok: boolean; error?: string }>;
  downloadNsfwModel(): Promise<{ ok: boolean; error?: string }>;
  downloadEmbeddedChatModel(isMobile?: boolean): Promise<{ ok: boolean; error?: string }>;

  hasEdits(photoId: string): Promise<boolean>;
  getEditProject(photoId: string): Promise<EditorLoadResult | null>;
  saveEditProject(payload: EditorSavePayload): Promise<boolean>;
  revertEdits(photoId: string): Promise<boolean>;
  rotatePhoto(photoId: string, direction: import('./types').RotateDirection): Promise<boolean>;
  loadBaseImage(photoId: string): Promise<string>;
  readEditBaseImage(photoId: string): Promise<string | null>;
  readMediaImage(photoId: string): Promise<{ base64: string; contentType: string } | null>;
  exportImage(options: ExportOptions): Promise<ExportResult>;

  onScanProgress(cb: (p: ScanProgress) => void): () => void;
  onDupeProgress(cb: (p: DupeProgress) => void): () => void;
  onOrganizeProgress(cb: (p: OrganizeProgress) => void): () => void;
  onAiProgress(cb: (p: AiProgress) => void): () => void;
  onRepairProgress(cb: (p: ImageRepairProgress) => void): () => void;
  onStraightenProgress(cb: (p: ImageStraightenProgress) => void): () => void;
  onMetadataEmbedProgress(cb: (p: MetadataEmbedProgress) => void): () => void;
  onPhoneBackupExportProgress(cb: (p: PhoneBackupExportProgress) => void): () => void;
  onPhotosChanged(cb: () => void): () => void;
  onSettingsChanged(cb: () => void): () => void;
  onReviewQueueReady(cb: (payload: ReviewQueueReadyEvent) => void): () => void;
  onReviewDelta(cb: (payload: ReviewDeltaEvent) => void): () => void;
  onClusterProgress(cb: (payload: ClusterProgressEvent) => void): () => void;
  onAutoAssignProgress(cb: (payload: AutoAssignProgress) => void): () => void;
}
