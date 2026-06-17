import type {
  AcceptTagsPayload,
  AcceptTagsBatchPayload,
  DismissTagsBatchPayload,
  ClearPlaceholdersResult,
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
  FaceBox,
  PersonUpdatePatch,
  UnifiedReviewQueue,
  ReviewPreviewOptions,
  ReviewQueueStats,
  ReviewQueueReadyEvent,
  ReviewDeltaEvent,
  ClusterProgressEvent,
  FaceRecord,
  FindSimilarOptions,
  FindSimilarResult,
  ImageRepairOptions,
  ImageRepairProgress,
  ImageRepairResult,
  ImageStraightenOptions,
  ImageStraightenProgress,
  ImageStraightenResult,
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
  PhoneEmail,
  PhoneMessageLink,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
  PhoneBrowserHistoryEntry,
  PhoneBackupExportResult,
  PersonExportResult,
  PhotosExportResult,
} from './types';

export interface MediaManagerApi {
  getSettings(): Promise<Settings>;
  setTheme(theme: ThemePreference): Promise<Settings>;
  updateAiSettings(patch: Partial<AiSettings>): Promise<Settings>;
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
  getPhoneCalendarEvents(locationId: string, query?: PhoneCalendarQuery): Promise<PhoneCalendarEvent[]>;
  getPhoneNotes(locationId: string, search?: string): Promise<PhoneNote[]>;
  getPhoneMail(locationId: string, search?: string): Promise<PhoneEmail[]>;
  getPhoneBrowserHistory(locationId: string, search?: string): Promise<PhoneBrowserHistoryEntry[]>;
  getPhotoMessageLink(photoId: string): Promise<PhoneMessageLink | null>;
  downloadBackupPhotos(photoIds: string[], destDir?: string): Promise<DownloadPhotosResult>;
  exportPhoneBackup(locationId: string, destDir?: string): Promise<PhoneBackupExportResult>;

  queryPhotos(options: PhotosQueryOptions): Promise<PhotosQueryResult>;
  queryPhotosSnapshot(options: PhotosQueryOptions): Promise<PhotosSnapshotResult>;
  getPhoto(id: string): Promise<(PhotoRecord & { hasEdits?: boolean; metadata?: PhotoMetadata }) | null>;
  getPhotoMetadata(id: string): Promise<PhotoMetadata | null>;
  updatePhotoMetadata(id: string, patch: PhotoMetadataUpdate): Promise<PhotoMetadata>;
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

  startAnalysis(options?: AnalyzeOptions): Promise<AnalyzeResult>;
  reembedFaces(): Promise<AnalyzeResult>;
  cancelAnalysis(): Promise<void>;
  getPhotoAnalysis(id: string): Promise<PhotoAnalysisDetail | null>;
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
  assignFace(faceId: string, patch: FaceAssignPatch): Promise<FaceRecord>;
  assignFacesBatch(payload: FaceAssignBatchPayload): Promise<FaceAssignBatchResult>;
  excludeFacesFromReviewCluster(
    payload: ExcludeFacesFromReviewPayload,
  ): Promise<ExcludeFacesFromReviewResult>;
  createManualFace(photoId: string, box: FaceBox): Promise<FaceRecord>;
  deleteFace(faceId: string): Promise<void>;
  updateFaceBox(faceId: string, box: FaceBox): Promise<FaceRecord>;
  getFaceReviewQueue(preview?: ReviewPreviewOptions): Promise<UnifiedReviewQueue>;
  getReviewQueueStats(): Promise<ReviewQueueStats>;
  acceptSuggestedTags(payload: AcceptTagsPayload): Promise<PhotoMetadata>;
  acceptSuggestedTagsBatch(payload: AcceptTagsBatchPayload): Promise<{ updated: number }>;
  dismissSuggestedTagsBatch(payload: DismissTagsBatchPayload): Promise<{ updated: number }>;
  getCaptionProviderStatus(): Promise<CaptionProviderStatus>;
  getAgentProviderStatus(): Promise<AgentProviderStatus>;
  runAssistantChat(request: AssistantChatRequest): Promise<AssistantChatResponse>;
  confirmAssistantAction(request: AssistantConfirmRequest): Promise<AssistantConfirmResponse>;
  getHardwareProfile(): Promise<AiProfileRecommendation>;
  getModelInstallStatus(): Promise<ModelInstallStatus>;
  getCloudFaceStatus(): Promise<CloudFaceStatus>;
  downloadEnhancedModels(): Promise<{ ok: boolean; error?: string }>;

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
  onPhotosChanged(cb: () => void): () => void;
  onReviewQueueReady(cb: (payload: ReviewQueueReadyEvent) => void): () => void;
  onReviewDelta(cb: (payload: ReviewDeltaEvent) => void): () => void;
  onClusterProgress(cb: (payload: ClusterProgressEvent) => void): () => void;
}
