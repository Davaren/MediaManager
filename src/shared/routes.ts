import type { MediaManagerApi } from './api.types';

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export type ApiRouteName = Exclude<
  keyof MediaManagerApi,
  | 'onScanProgress'
  | 'onDupeProgress'
  | 'onOrganizeProgress'
  | 'onAiProgress'
  | 'onRepairProgress'
  | 'onStraightenProgress'
  | 'onMetadataEmbedProgress'
  | 'onPhoneBackupExportProgress'
  | 'onPhotosChanged'
>;

export interface ApiRouteDefinition {
  /** MediaManagerApi method name (when exposed to the renderer). */
  name: ApiRouteName;
  httpMethod?: HttpMethod;
  /** Path under `/api`, e.g. `/settings` or `/photos/:id/metadata`. */
  httpPath?: string;
  /** IPC channel invoked by Electron preload; usually mirrors the legacy `domain:action` name. */
  ipcChannel: string;
  /** Skip auto HTTP wiring (dialog/shell-only, streaming, or bespoke handlers). */
  httpCustom?: boolean;
  /** Skip auto IPC wiring (dialog/shell flows registered manually in main). */
  ipcCustom?: boolean;
  /** Skip auto HTTP client wiring (multi-step, unwrap, or platform branching). */
  clientCustom?: boolean;
}

/** Internal IPC channels not exposed as top-level MediaManagerApi methods. */
export interface InternalIpcRoute {
  ipcChannel: string;
  description: string;
}

/** Server-only HTTP endpoints without a matching IPC channel. */
export interface HttpOnlyRoute {
  name: string;
  httpMethod: HttpMethod;
  httpPath: string;
}

/** Media streaming routes served over HTTP (Electron uses custom protocols). */
export interface MediaRoute {
  name: string;
  httpMethod: 'GET';
  httpPath: string;
}

export const API_ROUTE_MANIFEST: readonly ApiRouteDefinition[] = [
  // Settings
  { name: 'getSettings', httpMethod: 'GET', httpPath: '/settings', ipcChannel: 'settings:get' },
  { name: 'setTheme', httpMethod: 'PATCH', httpPath: '/settings/theme', ipcChannel: 'settings:setTheme' },
  { name: 'updateAiSettings', httpMethod: 'PATCH', httpPath: '/settings/ai', ipcChannel: 'settings:updateAi' },
  { name: 'updateGeneralSettings', httpMethod: 'PATCH', httpPath: '/settings/general', ipcChannel: 'settings:updateGeneral' },
  { name: 'getCacheStats', httpMethod: 'GET', httpPath: '/settings/cache', ipcChannel: 'cache:stats' },
  { name: 'clearCache', httpMethod: 'POST', httpPath: '/settings/cache/clear', ipcChannel: 'cache:clear' },
  {
    name: 'notifyAppLoadInteractive',
    httpMethod: 'POST',
    httpPath: '/startup/app-load-interactive',
    ipcChannel: 'startup:appLoadInteractive',
  },

  // Locations
  { name: 'addLocation', httpMethod: 'POST', httpPath: '/locations', ipcChannel: 'locations:add', ipcCustom: true, clientCustom: true },
  { name: 'addBackupLocation', httpMethod: 'POST', httpPath: '/locations', ipcChannel: 'locations:addBackup', ipcCustom: true, clientCustom: true },
  { name: 'pickBackup', httpMethod: 'POST', httpPath: '/locations/pick-backup', ipcChannel: 'locations:pickBackup', ipcCustom: true },
  { name: 'unlockLocation', httpMethod: 'POST', httpPath: '/locations/:id/unlock', ipcChannel: 'locations:unlock' },
  { name: 'getLocationStatus', httpMethod: 'GET', httpPath: '/locations/:id/status', ipcChannel: 'locations:status' },
  { name: 'getLocationCounts', httpMethod: 'GET', httpPath: '/locations/counts', ipcChannel: 'locations:counts' },
  { name: 'renameLocation', httpMethod: 'PATCH', httpPath: '/locations/:id/label', ipcChannel: 'locations:rename' },
  { name: 'removeLocation', httpMethod: 'DELETE', httpPath: '/locations/:id', ipcChannel: 'locations:remove' },
  { name: 'rescanLocation', httpMethod: 'POST', httpPath: '/locations/:id/rescan', ipcChannel: 'locations:rescan', clientCustom: true },
  { name: 'cancelLocationScan', httpMethod: 'POST', httpPath: '/locations/:id/scan/cancel', ipcChannel: 'locations:scanCancel', clientCustom: true },

  // Phone browser
  { name: 'getPhoneCapabilities', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/capabilities', ipcChannel: 'phone:capabilities' },
  { name: 'getPhoneChats', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/messages/chats', ipcChannel: 'phone:chats' },
  { name: 'getPhoneMessages', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/messages/chats/:chatId', ipcChannel: 'phone:messages', clientCustom: true },
  { name: 'getPhoneContacts', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/contacts', ipcChannel: 'phone:contacts' },
  { name: 'getPhoneContactMedia', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/contacts/:contactId/media', ipcChannel: 'phone:contactMedia' },
  { name: 'getPhoneCalendarEvents', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/calendar', ipcChannel: 'phone:calendar', clientCustom: true },
  { name: 'getPhoneNotes', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/notes', ipcChannel: 'phone:notes' },
  { name: 'getPhoneMail', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/mail', ipcChannel: 'phone:mail' },
  { name: 'getPhoneBrowserHistory', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/browser-history', ipcChannel: 'phone:browserHistory' },
  { name: 'getPhoneCalls', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/calls', ipcChannel: 'phone:calls' },
  { name: 'getPhoneVoicemail', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/voicemail', ipcChannel: 'phone:voicemail' },
  { name: 'getPhoneApps', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/apps', ipcChannel: 'phone:apps' },
  { name: 'getPhoneAppFiles', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/apps/:appId/files', ipcChannel: 'phone:appFiles', clientCustom: true },
  { name: 'getPhoneAppChats', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/apps/:app/chats', ipcChannel: 'phone:appChats' },
  { name: 'getPhoneAppMessages', httpMethod: 'GET', httpPath: '/locations/:locationId/phone/apps/:app/chats/:chatId/messages', ipcChannel: 'phone:appMessages', clientCustom: true },
  { name: 'exportPhoneBackups', httpMethod: 'POST', httpPath: '/backups/export', ipcChannel: 'phone:exportBackups', ipcCustom: true, clientCustom: true },
  { name: 'cancelPhoneBackupExport', httpMethod: 'POST', httpPath: '/backups/export/cancel', ipcChannel: 'phone:exportBackupsCancel' },
  { name: 'getPhotoMessageLink', httpMethod: 'GET', httpPath: '/photos/:photoId/message-link', ipcChannel: 'photos:messageLink', clientCustom: true },

  // Photos
  { name: 'queryPhotos', httpMethod: 'POST', httpPath: '/photos/query', ipcChannel: 'photos:query' },
  { name: 'queryPhotosSnapshot', httpMethod: 'POST', httpPath: '/photos/snapshot', ipcChannel: 'photos:snapshot' },
  { name: 'queryPhotosBootstrap', httpMethod: 'POST', httpPath: '/photos/query/bootstrap', ipcChannel: 'photos:bootstrap' },
  { name: 'queryPhotoIndices', httpMethod: 'POST', httpPath: '/photos/query/indices', ipcChannel: 'photos:indices' },
  { name: 'listGeoPlaces', httpMethod: 'GET', httpPath: '/geo/places', ipcChannel: 'geo:places' },
  { name: 'searchGeoPlaces', httpMethod: 'GET', httpPath: '/geo/places/search', ipcChannel: 'geo:searchPlaces' },
  { name: 'getGeoMapPoints', httpMethod: 'POST', httpPath: '/geo/map-points', ipcChannel: 'geo:mapPoints' },
  { name: 'startGeocodeJob', httpMethod: 'POST', httpPath: '/geo/geocode', ipcChannel: 'geo:geocode' },
  { name: 'cancelGeocodeJob', httpMethod: 'POST', httpPath: '/geo/geocode/cancel', ipcChannel: 'geo:geocodeCancel' },
  { name: 'rerunGpsBackfill', httpMethod: 'POST', httpPath: '/geo/gps-backfill', ipcChannel: 'geo:gpsBackfill' },
  { name: 'updateGeoSettings', httpMethod: 'PATCH', httpPath: '/geo/settings', ipcChannel: 'geo:updateSettings' },
  { name: 'exportPhotos', httpMethod: 'POST', httpPath: '/photos/export', ipcChannel: 'photos:export', ipcCustom: true, clientCustom: true },
  { name: 'exportPhotosFromQuery', httpMethod: 'POST', httpPath: '/photos/export-query', ipcChannel: 'photos:exportQuery', ipcCustom: true, clientCustom: true },
  { name: 'getPhoto', httpMethod: 'GET', httpPath: '/photos/:id', ipcChannel: 'photos:get' },
  { name: 'getPhotoMetadata', httpMethod: 'GET', httpPath: '/photos/:id/metadata', ipcChannel: 'photos:getMetadata' },
  { name: 'updatePhotoMetadata', httpMethod: 'PATCH', httpPath: '/photos/:id/metadata', ipcChannel: 'photos:updateMetadata' },
  { name: 'embedPhotoMetadata', httpMethod: 'POST', httpPath: '/photos/:id/embed-metadata', ipcChannel: 'photos:embedMetadata' },
  { name: 'planEmbedMetadata', httpMethod: 'POST', httpPath: '/photos/embed-metadata/plan', ipcChannel: 'photos:planEmbedMetadata' },
  { name: 'embedPhotos', httpMethod: 'POST', httpPath: '/photos/embed-metadata', ipcChannel: 'photos:embedMetadataBatch' },
  { name: 'cancelEmbedMetadata', httpMethod: 'POST', httpPath: '/photos/embed-metadata/cancel', ipcChannel: 'photos:embedMetadataCancel' },
  { name: 'syncPhotos', httpMethod: 'GET', httpPath: '/photos/sync', ipcChannel: 'photos:sync', clientCustom: true },
  { name: 'syncAiData', httpMethod: 'GET', httpPath: '/ai/sync', ipcChannel: 'ai:sync', clientCustom: true },
  { name: 'revealPhoto', ipcChannel: 'photos:reveal', ipcCustom: true, httpCustom: true, clientCustom: true },
  { name: 'openPhotoExternal', ipcChannel: 'photos:openExternal', ipcCustom: true, httpCustom: true, clientCustom: true },
  { name: 'downloadBackupPhotos', httpMethod: 'POST', httpPath: '/photos/download-backup', ipcChannel: 'photos:downloadBackup', ipcCustom: true, clientCustom: true },
  { name: 'findSimilar', httpMethod: 'POST', httpPath: '/photos/find-similar', ipcChannel: 'photos:findSimilar' },
  { name: 'pickFolder', httpMethod: 'POST', httpPath: '/photos/pick-folder', ipcChannel: 'photos:pickFolder', ipcCustom: true },
  { name: 'createFolder', httpMethod: 'POST', httpPath: '/photos/create-folder', ipcChannel: 'photos:createFolder', clientCustom: true },
  { name: 'planMoveToFolder', httpMethod: 'POST', httpPath: '/photos/plan-move', ipcChannel: 'photos:planMoveToFolder' },

  // Organize
  { name: 'planOrganize', httpMethod: 'POST', httpPath: '/organize/plan', ipcChannel: 'organize:plan' },
  { name: 'applyOrganize', httpMethod: 'POST', httpPath: '/organize/apply', ipcChannel: 'organize:apply' },
  { name: 'cleanupEmptyDirs', httpMethod: 'POST', httpPath: '/organize/cleanup-empty-dirs', ipcChannel: 'organize:cleanupEmptyDirs' },

  // Dupes
  { name: 'scanDupes', httpMethod: 'POST', httpPath: '/dupes/scan', ipcChannel: 'dupes:scan' },
  { name: 'cancelDupes', httpMethod: 'POST', httpPath: '/dupes/cancel', ipcChannel: 'dupes:cancel', clientCustom: true },
  { name: 'trashPhotos', httpMethod: 'POST', httpPath: '/dupes/trash', ipcChannel: 'dupes:trash' },

  // Image repair
  { name: 'repairImages', httpMethod: 'POST', httpPath: '/images/repair', ipcChannel: 'images:repair' },
  { name: 'cancelImageRepair', httpMethod: 'POST', httpPath: '/images/repair/cancel', ipcChannel: 'images:repairCancel', clientCustom: true },
  // Image straighten
  { name: 'straightenImages', httpMethod: 'POST', httpPath: '/images/straighten', ipcChannel: 'images:straighten' },
  { name: 'cancelImageStraighten', httpMethod: 'POST', httpPath: '/images/straighten/cancel', ipcChannel: 'images:straightenCancel', clientCustom: true },
  { name: 'straightenPhoto', httpMethod: 'POST', httpPath: '/photos/:photoId/straighten', ipcChannel: 'photos:straighten', clientCustom: true },
  { name: 'hasStraightenBackup', httpMethod: 'GET', httpPath: '/photos/:photoId/straighten/backup', ipcChannel: 'photos:straightenBackup', clientCustom: true },
  { name: 'restoreStraightenBackup', httpMethod: 'POST', httpPath: '/photos/:photoId/straighten/restore', ipcChannel: 'photos:straightenRestore', clientCustom: true },

  // AI
  { name: 'startAnalysis', httpMethod: 'POST', httpPath: '/ai/analyze', ipcChannel: 'ai:analyze' },
  { name: 'reembedFaces', httpMethod: 'POST', httpPath: '/ai/reembed', ipcChannel: 'ai:reembed' },
  { name: 'cancelAnalysis', httpMethod: 'POST', httpPath: '/ai/cancel', ipcChannel: 'ai:cancel', clientCustom: true },
  { name: 'getPhotoAnalysis', httpMethod: 'GET', httpPath: '/photos/:id/analysis', ipcChannel: 'ai:getPhotoAnalysis' },
  { name: 'listPeopleBasic', httpMethod: 'GET', httpPath: '/ai/people/basic', ipcChannel: 'ai:listPeopleBasic' },
  { name: 'listPeople', httpMethod: 'GET', httpPath: '/ai/people', ipcChannel: 'ai:listPeople' },
  { name: 'listPersonFaces', httpMethod: 'GET', httpPath: '/ai/people/:personId/faces', ipcChannel: 'ai:listPersonFaces' },
  { name: 'getPersonDetail', httpMethod: 'GET', httpPath: '/ai/people/:personId/detail', ipcChannel: 'ai:getPersonDetail' },
  { name: 'exportPerson', httpMethod: 'POST', httpPath: '/ai/people/:personId/export', ipcChannel: 'people:export', ipcCustom: true, clientCustom: true },
  { name: 'createPerson', httpMethod: 'POST', httpPath: '/ai/people', ipcChannel: 'ai:createPerson' },
  { name: 'updatePerson', httpMethod: 'PATCH', httpPath: '/ai/people/:personId', ipcChannel: 'ai:updatePerson' },
  { name: 'deletePerson', httpMethod: 'DELETE', httpPath: '/ai/people/:personId', ipcChannel: 'ai:deletePerson', clientCustom: true },
  { name: 'mergePeople', httpMethod: 'POST', httpPath: '/ai/people/merge', ipcChannel: 'ai:mergePeople' },
  { name: 'clearAllPlaceholders', httpMethod: 'POST', httpPath: '/ai/people/clear-placeholders', ipcChannel: 'ai:clearPlaceholders' },
  { name: 'listCharacterReferenceSheets', httpMethod: 'GET', httpPath: '/ai/people/:personId/character-reference-sheets', ipcChannel: 'ai:listCharacterReferenceSheets' },
  { name: 'getCharacterReferenceSheet', httpMethod: 'GET', httpPath: '/ai/people/:personId/character-reference-sheets/:eraKey', ipcChannel: 'ai:getCharacterReferenceSheet' },
  { name: 'buildCharacterReferenceSheet', httpMethod: 'POST', httpPath: '/ai/people/:personId/character-reference-sheets/build', ipcChannel: 'ai:buildCharacterReferenceSheet' },
  { name: 'setCharacterReferenceSheetActive', httpMethod: 'PATCH', httpPath: '/ai/people/:personId/character-reference-sheets/:eraKey/active', ipcChannel: 'ai:setCharacterReferenceSheetActive' },
  { name: 'renameCharacterReferenceSheetLabel', httpMethod: 'PATCH', httpPath: '/ai/people/:personId/character-reference-sheets/:eraKey/label', ipcChannel: 'ai:renameCharacterReferenceSheetLabel' },
  { name: 'assignCharacterReferenceSheetSlot', httpMethod: 'PATCH', httpPath: '/ai/people/:personId/character-reference-sheets/:eraKey/slots/:slotKey', ipcChannel: 'ai:assignCharacterReferenceSheetSlot' },
  { name: 'deleteCharacterReferenceSheet', httpMethod: 'DELETE', httpPath: '/ai/people/:personId/character-reference-sheets/:eraKey', ipcChannel: 'ai:deleteCharacterReferenceSheet' },
  { name: 'normalizeCharacterReferenceSheet', httpMethod: 'POST', httpPath: '/ai/people/:personId/character-reference-sheets/:eraKey/normalize', ipcChannel: 'ai:normalizeCharacterReferenceSheet' },
  { name: 'getCharacterSheetNormalizeProgress', httpMethod: 'GET', httpPath: '/ai/people/:personId/character-reference-sheets/:eraKey/normalize/:taskId', ipcChannel: 'ai:getCharacterSheetNormalizeProgress' },
  { name: 'cancelCharacterSheetNormalize', httpMethod: 'POST', httpPath: '/ai/people/:personId/character-reference-sheets/:eraKey/normalize/:taskId/cancel', ipcChannel: 'ai:cancelCharacterSheetNormalize' },
  { name: 'regenerateCharacterReferenceSheetSlot', httpMethod: 'POST', httpPath: '/ai/people/:personId/character-reference-sheets/:eraKey/slots/:slotKey/regenerate', ipcChannel: 'ai:regenerateCharacterReferenceSheetSlot' },
  { name: 'exportCharacterReferenceSheet', httpMethod: 'POST', httpPath: '/ai/people/:personId/character-reference-sheets/:eraKey/export', ipcChannel: 'ai:exportCharacterReferenceSheet', ipcCustom: true, clientCustom: true },
  { name: 'assignFace', httpMethod: 'PATCH', httpPath: '/ai/faces/:faceId', ipcChannel: 'ai:assignFace' },
  { name: 'assignFacesBatch', httpMethod: 'POST', httpPath: '/ai/faces/assign-batch', ipcChannel: 'ai:assignFacesBatch' },
  { name: 'excludeFacesFromReviewCluster', httpMethod: 'POST', httpPath: '/ai/review/exclude-faces', ipcChannel: 'ai:excludeFacesFromReview' },
  { name: 'skipFacesFromReview', httpMethod: 'POST', httpPath: '/ai/review/skip-faces', ipcChannel: 'ai:skipFacesFromReview' },
  { name: 'deleteFacesBatch', httpMethod: 'POST', httpPath: '/ai/review/delete-faces', ipcChannel: 'ai:deleteFacesBatch' },
  { name: 'includeFacesInReview', httpMethod: 'POST', httpPath: '/ai/review/include-faces', ipcChannel: 'ai:includeFacesInReview' },
  { name: 'getFaceMatchSuggestions', httpMethod: 'GET', httpPath: '/ai/faces/:faceId/matches', ipcChannel: 'ai:getFaceMatchSuggestions' },
  { name: 'createManualFace', httpMethod: 'POST', httpPath: '/ai/faces', ipcChannel: 'ai:createManualFace' },
  { name: 'deleteFace', httpMethod: 'DELETE', httpPath: '/ai/faces/:faceId', ipcChannel: 'ai:deleteFace', clientCustom: true },
  { name: 'updateFaceBox', httpMethod: 'PATCH', httpPath: '/ai/faces/:faceId/box', ipcChannel: 'ai:updateFaceBox' },
  { name: 'getFaceReviewQueue', httpMethod: 'GET', httpPath: '/ai/review', ipcChannel: 'ai:reviewClusters' },
  { name: 'refreshFaceReviewQueue', httpMethod: 'POST', httpPath: '/ai/review/refresh', ipcChannel: 'ai:reviewRefresh' },
  { name: 'previewAutoAssignPass', httpMethod: 'GET', httpPath: '/ai/review/auto-assign/preview', ipcChannel: 'ai:reviewAutoAssignPreview' },
  { name: 'runAutoAssignPass', httpMethod: 'POST', httpPath: '/ai/review/auto-assign', ipcChannel: 'ai:reviewAutoAssign' },
  { name: 'getReviewQueueStats', httpMethod: 'GET', httpPath: '/ai/review/stats', ipcChannel: 'ai:reviewQueueStats' },
  { name: 'acceptSuggestedTags', httpMethod: 'POST', httpPath: '/ai/tags/accept', ipcChannel: 'ai:acceptTags' },
  { name: 'acceptSuggestedTagsBatch', httpMethod: 'POST', httpPath: '/ai/tags/accept-batch', ipcChannel: 'ai:acceptTagsBatch' },
  { name: 'dismissSuggestedTagsBatch', httpMethod: 'POST', httpPath: '/ai/tags/dismiss-batch', ipcChannel: 'ai:dismissTagsBatch' },
  { name: 'clearNsfwFlag', httpMethod: 'POST', httpPath: '/ai/nsfw/clear', ipcChannel: 'ai:clearNsfwFlag' },
  { name: 'getCaptionProviderStatus', httpMethod: 'GET', httpPath: '/ai/caption-provider-status', ipcChannel: 'ai:captionProviderStatus' },
  { name: 'getAgentProviderStatus', httpMethod: 'GET', httpPath: '/ai/agent-provider-status', ipcChannel: 'ai:agentProviderStatus' },
  { name: 'getAiCapabilityStatus', httpMethod: 'GET', httpPath: '/ai/capability-status', ipcChannel: 'ai:capabilityStatus' },
  { name: 'getOllamaModels', httpMethod: 'GET', httpPath: '/ai/ollama-models', ipcChannel: 'ai:ollamaModels' },
  { name: 'runAssistantChat', httpMethod: 'POST', httpPath: '/ai/assistant/chat', ipcChannel: 'ai:assistantChat' },
  { name: 'confirmAssistantAction', httpMethod: 'POST', httpPath: '/ai/assistant/confirm', ipcChannel: 'ai:assistantConfirm' },
  { name: 'synthesizeAssistantTts', httpMethod: 'POST', httpPath: '/ai/assistant/tts', ipcChannel: 'ai:assistantTts' },
  { name: 'createAssistantVoiceSession', httpMethod: 'POST', httpPath: '/ai/assistant/voice-session', ipcChannel: 'ai:assistantVoiceSession' },
  { name: 'runAssistantVoiceTool', httpMethod: 'POST', httpPath: '/ai/assistant/voice-tool', ipcChannel: 'ai:assistantVoiceTool' },
  {
    name: 'saveAssistantGeneratedImage',
    httpMethod: 'POST',
    httpPath: '/ai/assistant/save-image',
    ipcChannel: 'ai:assistantSaveImage',
    clientCustom: true,
  },
  { name: 'startGeneration', httpMethod: 'POST', httpPath: '/ai/generate', ipcChannel: 'ai:startGeneration' },
  { name: 'getGenerationStatus', httpMethod: 'GET', httpPath: '/ai/generate/:jobId', ipcChannel: 'ai:getGenerationStatus' },
  { name: 'getHardwareProfile', httpMethod: 'GET', httpPath: '/ai/hardware-profile', ipcChannel: 'ai:hardwareProfile' },
  { name: 'getModelInstallStatus', httpMethod: 'GET', httpPath: '/ai/model-install-status', ipcChannel: 'ai:modelInstallStatus' },
  { name: 'getCloudFaceStatus', httpMethod: 'GET', httpPath: '/ai/cloud-face-status', ipcChannel: 'ai:cloudFaceStatus' },
  { name: 'downloadEnhancedModels', httpMethod: 'POST', httpPath: '/ai/download-enhanced-models', ipcChannel: 'ai:downloadEnhancedModels' },
  { name: 'downloadNsfwModel', httpMethod: 'POST', httpPath: '/ai/download-nsfw-model', ipcChannel: 'ai:downloadNsfwModel' },
  { name: 'downloadEmbeddedChatModel', httpMethod: 'POST', httpPath: '/ai/download-embedded-chat-model', ipcChannel: 'ai:downloadEmbeddedChatModel' },

  // Edits
  { name: 'hasEdits', httpMethod: 'GET', httpPath: '/edits/:photoId/has', ipcChannel: 'edits:has', clientCustom: true },
  { name: 'getEditProject', httpMethod: 'GET', httpPath: '/edits/:photoId', ipcChannel: 'edits:get' },
  { name: 'saveEditProject', httpMethod: 'POST', httpPath: '/edits/save', ipcChannel: 'edits:save', clientCustom: true },
  { name: 'revertEdits', httpMethod: 'POST', httpPath: '/edits/:photoId/revert', ipcChannel: 'edits:revert', clientCustom: true },
  { name: 'rotatePhoto', httpMethod: 'POST', httpPath: '/photos/:photoId/rotate', ipcChannel: 'photos:rotate', clientCustom: true },
  { name: 'loadBaseImage', httpMethod: 'GET', httpPath: '/edits/:photoId/load-base', ipcChannel: 'edits:loadBase', clientCustom: true },
  { name: 'readEditBaseImage', ipcChannel: 'edits:readBaseImage', httpCustom: true, clientCustom: true },
  { name: 'readMediaImage', ipcChannel: 'media:readImage', httpCustom: true, clientCustom: true },
  { name: 'exportImage', httpMethod: 'POST', httpPath: '/edits/export', ipcChannel: 'edits:export' },
] as const;

export const INTERNAL_IPC_ROUTES: readonly InternalIpcRoute[] = [
  { ipcChannel: 'locations:addBackupPath', description: 'Add backup location when path is already known' },
];

export const HTTP_ONLY_ROUTES: readonly HttpOnlyRoute[] = [
  { name: 'health', httpMethod: 'GET', httpPath: '/health' },
  { name: 'events', httpMethod: 'GET', httpPath: '/events' },
  { name: 'locationsPick', httpMethod: 'POST', httpPath: '/locations/pick' },
  { name: 'pickExportFolder', httpMethod: 'POST', httpPath: '/photos/pick-export-folder' },
];

export const MEDIA_ROUTES: readonly MediaRoute[] = [
  { name: 'mediaThumb', httpMethod: 'GET', httpPath: '/media/thumb/:id' },
  { name: 'mediaFull', httpMethod: 'GET', httpPath: '/media/full/:id' },
  { name: 'mediaMotion', httpMethod: 'GET', httpPath: '/media/motion/:id' },
  { name: 'mediaEditBase', httpMethod: 'GET', httpPath: '/media/edit-base/:id' },
  { name: 'mediaFace', httpMethod: 'GET', httpPath: '/media/face/:id' },
  { name: 'mediaPersonAvatar', httpMethod: 'GET', httpPath: '/media/person-avatar/:id' },
  {
    name: 'mediaCharacterSheetPanel',
    httpMethod: 'GET',
    httpPath: '/media/character-sheet/:personId/:eraKey/:slotKey',
  },
  {
    name: 'mediaContactAvatar',
    httpMethod: 'GET',
    httpPath: '/locations/:locationId/phone/contacts/:contactId/avatar',
  },
  {
    name: 'mediaVoicemailAudio',
    httpMethod: 'GET',
    httpPath: '/locations/:locationId/phone/voicemail/:entryId/audio',
  },
  {
    name: 'mediaAppFile',
    httpMethod: 'GET',
    httpPath: '/locations/:locationId/phone/apps/:appId/file',
  },
  { name: 'generationPreview', httpMethod: 'GET', httpPath: '/ai/generate/:jobId/preview' },
];

/** Push channels broadcast from main/server to renderer clients. */
export const IPC_EVENT_CHANNELS = [
  'scan:progress',
  'dupes:progress',
  'organize:progress',
  'ai:progress',
  'repair:progress',
  'straighten:progress',
  'metadata-embed:progress',
  'phone-backup-export:progress',
  'photos:changed',
  'settings:changed',
  'ai:reviewQueueReady',
  'ai:reviewDelta',
  'ai:clusterProgress',
  'ai:autoAssignProgress',
] as const;

export type IpcEventChannel = (typeof IPC_EVENT_CHANNELS)[number];

export interface MatchedHttpRoute {
  route: ApiRouteDefinition;
  params: Record<string, string>;
}

function splitHttpPath(httpPath: string): string[] {
  return httpPath.replace(/^\//, '').split('/').filter(Boolean);
}

export function matchManifestHttpRoute(
  method: string,
  pathname: string,
): MatchedHttpRoute | null {
  const segments = pathname.replace(/^\//, '').split('/').filter(Boolean);
  if (segments[0] !== 'api') return null;
  const resourceSegments = segments.slice(1);

  for (const route of API_ROUTE_MANIFEST) {
    if (route.httpCustom || !route.httpMethod || !route.httpPath) continue;
    if (route.httpMethod !== method) continue;

    const patternSegments = splitHttpPath(route.httpPath);
    if (patternSegments.length !== resourceSegments.length) continue;

    const params: Record<string, string> = {};
    let matched = true;
    for (let i = 0; i < patternSegments.length; i++) {
      const pattern = patternSegments[i];
      const value = resourceSegments[i];
      if (pattern.startsWith(':')) {
        params[pattern.slice(1)] = decodeURIComponent(value);
      } else if (pattern !== value) {
        matched = false;
        break;
      }
    }
    if (matched) return { route, params };
  }
  return null;
}

export function matchHttpOnlyRoute(
  method: string,
  pathname: string,
): { route: HttpOnlyRoute; params: Record<string, string> } | null {
  const segments = pathname.replace(/^\//, '').split('/').filter(Boolean);
  if (segments[0] !== 'api') return null;
  const resourceSegments = segments.slice(1);

  for (const route of HTTP_ONLY_ROUTES) {
    if (route.httpMethod !== method) continue;
    const patternSegments = splitHttpPath(route.httpPath);
    if (patternSegments.length !== resourceSegments.length) continue;

    const params: Record<string, string> = {};
    let matched = true;
    for (let i = 0; i < patternSegments.length; i++) {
      const pattern = patternSegments[i];
      const value = resourceSegments[i];
      if (pattern.startsWith(':')) {
        params[pattern.slice(1)] = decodeURIComponent(value);
      } else if (pattern !== value) {
        matched = false;
        break;
      }
    }
    if (matched) return { route, params };
  }
  return null;
}

export function matchMediaRoute(
  method: string,
  pathname: string,
): { route: MediaRoute; params: Record<string, string> } | null {
  const segments = pathname.replace(/^\//, '').split('/').filter(Boolean);
  if (segments[0] !== 'api') return null;
  const resourceSegments = segments.slice(1);

  for (const route of MEDIA_ROUTES) {
    if (route.httpMethod !== method) continue;
    const patternSegments = splitHttpPath(route.httpPath);
    if (patternSegments.length !== resourceSegments.length) continue;

    const params: Record<string, string> = {};
    let matched = true;
    for (let i = 0; i < patternSegments.length; i++) {
      const pattern = patternSegments[i];
      const value = resourceSegments[i];
      if (pattern.startsWith(':')) {
        params[pattern.slice(1)] = decodeURIComponent(value);
      } else if (pattern !== value) {
        matched = false;
        break;
      }
    }
    if (matched) return { route, params };
  }
  return null;
}

export function getRouteByName(name: ApiRouteName): ApiRouteDefinition | undefined {
  return API_ROUTE_MANIFEST.find((route) => route.name === name);
}

export function getRouteByIpcChannel(ipcChannel: string): ApiRouteDefinition | undefined {
  return API_ROUTE_MANIFEST.find((route) => route.ipcChannel === ipcChannel);
}

export function getManifestHttpRoutes(): ApiRouteDefinition[] {
  return API_ROUTE_MANIFEST.filter((route) => route.httpPath && route.httpMethod && !route.httpCustom);
}

export function getManifestIpcRoutes(): ApiRouteDefinition[] {
  return API_ROUTE_MANIFEST.filter((route) => !route.ipcCustom);
}

export function getManifestClientRoutes(): ApiRouteDefinition[] {
  return API_ROUTE_MANIFEST.filter((route) => route.httpPath && route.httpMethod && !route.clientCustom);
}
