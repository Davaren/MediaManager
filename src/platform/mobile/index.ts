import type { MediaManagerApi } from '../../shared/api.types';
import { API_ROUTE_MANIFEST } from '../../shared/routes';
import type {
  AnalyzeOptions,
  AiSyncResult,
  DupeGroup,
  DupeScanOptions,
  EditorSavePayload,
  ExportOptions,
  ExportResult,
  FindSimilarOptions,
  FindSimilarResult,
  ManagedLocation,
  OrganizeOptions,
  OrganizePlan,
  CleanupEmptyDirsOptions,
  PhotosQueryOptions,
  PhotosQueryResult,
  PhotosSyncResult,
  ScanProgress,
  Settings,
  ThemePreference,
  TrashResult,
} from '../../shared/types';
import { DEFAULT_AI_SETTINGS, DEFAULT_SIMILAR_THRESHOLD } from '../../shared/types';
import { deleteGalleryAssets, scanGalleryLocation } from './gallery';
import { dhashFromUri, sha256FromUri } from './dupes';
import { getMobileHashStore, wrapMobileHashStore } from './hashStore';
import { findDuplicateGroups } from '../../shared/duplicateScan';
import { runPool } from '../../shared/workPool';
import { hammingDistance } from '../../shared/duplicateGrouping';
import { adjacentBucketKeys, dhashBucketKeyFromHex } from '../../shared/dhashCodec';
import {
  getMobileEditProject,
  getMobileEditUpdatedAt,
  hasMobileEdits,
  loadPersistedEdits,
  revertMobileEdits,
  saveMobileEditProject,
} from './edits';
import { emitMobileEvent, subscribeMobileEvent } from './events';
import { clearMobileMediaUrl, ensureMediaBlobUrl } from './mediaUrls';
import { runMobileAssistantChat, confirmMobileAssistantAction } from './assistantRun';
import { preloadEmbeddedWorker } from '../../ai/embedded/gemmaClient';
import { EMBEDDED_GEMMA_PROFILES } from '../../shared/embeddedLlm/profiles';
import {
  backfillMobileDateTaken,
  getMobileStoreSync,
  loadMobileStore,
  saveEditFlags,
  saveIndex,
  saveMetadataMap,
  saveSettings,
  toPhotoSummary,
} from './store';
import { createMobilePhotoQueryRepository } from './mobilePhotoQueryRepository';
import { bumpMobileCatalogRevision, isMobileCatalogMigrated, updateMobileMetadataInDb } from './mobileCatalogDb';
import { getMobileLocationCounts } from './mobileSqlQuery';

const GALLERY_LOCATION_ID = 'device-gallery';

let dupeCancel = false;

function unsupported<T>(feature: string): Promise<T> {
  return Promise.reject(new Error(`${feature} is not available on mobile`));
}

function galleryLocation(): ManagedLocation {
  return {
    id: GALLERY_LOCATION_ID,
    path: 'Device Gallery',
    addedAt: Date.now(),
    kind: 'folder',
    label: 'Device Gallery',
  };
}

let galleryIndexPromise: Promise<void> | null = null;

async function ensureGalleryLocationReady(): Promise<void> {
  const store = await loadMobileStore();
  const hasGallery = store.settings.locations.some((l) => l.id === GALLERY_LOCATION_ID);
  if (!hasGallery) {
    store.settings.locations = [galleryLocation(), ...store.settings.locations];
    await saveSettings(store.settings);
  }
}

function startGalleryIndexIfNeeded(): Promise<void> {
  if (galleryIndexPromise) return galleryIndexPromise;
  galleryIndexPromise = (async () => {
    const store = await loadMobileStore();
    if (Object.keys(store.index.photos).length > 0) {
      if (backfillMobileDateTaken(store)) {
        await saveMetadataMap(store.metadata);
      }
      return;
    }

    const location =
      store.settings.locations.find((l) => l.id === GALLERY_LOCATION_ID) ?? galleryLocation();
    const photos = await scanGalleryLocation(location, (progress: ScanProgress) => {
      emitMobileEvent('scan:progress', progress);
    });
    store.index.photos = photos;
    store.index.revision += 1;
    backfillMobileDateTaken(store);
    await saveIndex(store.index);
    await saveMetadataMap(store.metadata);
    await loadPersistedEdits(Object.keys(photos));
    emitMobileEvent('photos:changed', undefined);
  })().catch((err) => {
    galleryIndexPromise = null;
    throw err;
  });
  return galleryIndexPromise;
}

async function ensureGalleryIndexed(): Promise<void> {
  await ensureGalleryLocationReady();
  await startGalleryIndexIfNeeded();
}

let mobilePhotoQueryRepo: ReturnType<typeof createMobilePhotoQueryRepository> | null = null;

function getMobilePhotoQueryRepo() {
  if (!mobilePhotoQueryRepo) {
    mobilePhotoQueryRepo = createMobilePhotoQueryRepository(
      () => getMobileStoreSync(),
      () => getMobileStoreSync().settings.locations.map((l) => l.id),
    );
  }
  return mobilePhotoQueryRepo;
}

// Route manifest documents the full desktop/web API surface; mobile keeps explicit stubs below.
void API_ROUTE_MANIFEST;

export function createMobileApi(): MediaManagerApi {
  return {
    isReady: () => loadMobileStore().then(() => undefined),

    getSettings: async () => {
      await ensureGalleryLocationReady();
      void startGalleryIndexIfNeeded();
      return getMobileStoreSync().settings;
    },
    setTheme: async (theme: ThemePreference) => {
      const store = await loadMobileStore();
      store.settings.theme = theme;
      await saveSettings(store.settings);
      return store.settings;
    },
    updateAiSettings: async () => getMobileStoreSync().settings,
    updateGeneralSettings: async () => getMobileStoreSync().settings,

    addLocation: async () => {
      await ensureGalleryIndexed();
      return getMobileStoreSync().settings;
    },
    addBackupLocation: () => unsupported('Phone backup import'),
    pickBackup: async () => null,
    unlockLocation: async () => getMobileStoreSync().settings,
    getLocationStatus: async () => null,
    getLocationCounts: async () => {
      await ensureGalleryIndexed();
      if (await isMobileCatalogMigrated()) {
        return getMobileLocationCounts();
      }
      const store = getMobileStoreSync();
      const byLocation: Record<string, number> = {};
      for (const photo of Object.values(store.index.photos)) {
        byLocation[photo.locationId] = (byLocation[photo.locationId] ?? 0) + 1;
      }
      return { total: Object.keys(store.index.photos).length, byLocation };
    },
    renameLocation: async (id, label) => {
      const store = await loadMobileStore();
      store.settings.locations = store.settings.locations.map((l) =>
        l.id === id ? { ...l, label } : l,
      );
      await saveSettings(store.settings);
      return store.settings;
    },
    removeLocation: async (id, options) => {
      const store = await loadMobileStore();
      const purgeArtifacts = options?.purgeArtifacts ?? false;
      store.settings.locations = store.settings.locations.filter((l) => l.id !== id);
      for (const [photoId, photo] of Object.entries(store.index.photos)) {
        if (photo.locationId === id) {
          delete store.index.photos[photoId];
          const hashStore = await getMobileHashStore();
          await hashStore.removeAsync(photoId);
          if (purgeArtifacts) {
            delete store.metadata[photoId];
            delete store.editFlags[photoId];
            clearMobileMediaUrl(photoId);
          }
        }
      }
      store.index.revision += 1;
      const saves = [saveSettings(store.settings), saveIndex(store.index)];
      if (purgeArtifacts) {
        saves.push(saveMetadataMap(store.metadata), saveEditFlags(store.editFlags));
      }
      await Promise.all(saves);
      emitMobileEvent('photos:changed', undefined);
      return store.settings;
    },
    rescanLocation: async (id) => {
      const store = await loadMobileStore();
      const location = store.settings.locations.find((l) => l.id === id);
      if (!location) return;
      const photos = await scanGalleryLocation(location, (progress) => emitMobileEvent('scan:progress', progress));
      store.index.photos = { ...store.index.photos, ...photos };
      store.index.revision += 1;
      await saveIndex(store.index);
      emitMobileEvent('photos:changed', undefined);
    },
    cancelLocationScan: async () => undefined,

    getPhoneCapabilities: () => unsupported('Phone browser'),
    getPhoneChats: () => unsupported('Phone browser'),
    getPhoneMessages: () => unsupported('Phone browser'),
    getPhoneContacts: () => unsupported('Phone browser'),
    getPhoneContactMedia: () => unsupported('Phone browser'),
    getPhoneCalendarEvents: () => unsupported('Phone browser'),
    getPhoneNotes: () => unsupported('Phone browser'),
    getPhoneMail: () => unsupported('Phone browser'),
    getPhoneBrowserHistory: () => unsupported('Phone browser'),
    getPhoneCalls: () => unsupported('Phone browser'),
    getPhoneVoicemail: () => unsupported('Phone browser'),
    getPhoneApps: () => unsupported('Phone browser'),
    getPhoneAppFiles: () => unsupported('Phone browser'),
    getPhoneAppChats: () => unsupported('Phone browser'),
    getPhoneAppMessages: () => unsupported('Phone browser'),
    getPhotoMessageLink: async () => null,
    downloadBackupPhotos: () => unsupported('Backup download'),
    exportPhoneBackups: () => unsupported('Backup export'),
    cancelPhoneBackupExport: () => unsupported('Backup export'),

    queryPhotos: async (options: PhotosQueryOptions): Promise<PhotosQueryResult> => {
      await ensureGalleryIndexed();
      const repo = getMobilePhotoQueryRepo();
      const offset = options.offset ?? 0;
      const limit = options.limit ?? 400;
      const { ids, total } = await repo.queryPageAsync(options, offset, limit);
      const summaries = repo.enrichSummaries(ids);
      const photos = ids
        .map((id) => summaries.get(id))
        .filter((p): p is NonNullable<typeof p> => p != null);
      return {
        sections: [{ title: '', photos }],
        total,
        hasMore: offset + photos.length < total,
        offset,
        sectionBoundaries: [],
      };
    },
    queryPhotosSnapshot: async (options: PhotosQueryOptions) => {
      await ensureGalleryIndexed();
      return getMobilePhotoQueryRepo().querySnapshotAsync(options);
    },
    queryPhotosBootstrap: async (options: PhotosQueryOptions) => {
      await ensureGalleryIndexed();
      const repo = getMobilePhotoQueryRepo();
      const snapshot = await repo.querySnapshotAsync(options);
      const limit = 400;
      const { ids } = await repo.queryPageAsync(options, 0, limit);
      const summaries = repo.enrichSummaries(ids);
      const photos = ids
        .map((id) => summaries.get(id))
        .filter((p): p is NonNullable<typeof p> => p != null);
      return {
        total: snapshot.total,
        sectionBoundaries: snapshot.sectionBoundaries,
        page: { offset: 0, ids, photos },
      };
    },
    queryPhotoIndices: async (options: PhotosQueryOptions, photoIds: string[]) => {
      await ensureGalleryIndexed();
      const snapshot = await getMobilePhotoQueryRepo().querySnapshotAsync(options);
      const sortedIds = snapshot.sortedIds ?? [];
      const indices: Record<string, number> = {};
      for (const id of photoIds) {
        const idx = sortedIds.indexOf(id);
        if (idx >= 0) indices[id] = idx;
      }
      return { indices };
    },
    getPhoto: async (id) => {
      await ensureGalleryIndexed();
      const store = getMobileStoreSync();
      const photo = store.index.photos[id];
      if (!photo) return null;
      return {
        ...photo,
        hasEdits: !!store.editFlags[id],
        metadata: store.metadata[id],
      };
    },
    getPhotoMetadata: async (id) => getMobileStoreSync().metadata[id] ?? null,
    updatePhotoMetadata: async (id, patch) => {
      const store = await loadMobileStore();
      const existing = store.metadata[id] ?? {};
      const next = await updateMobileMetadataInDb(id, patch, existing);
      store.metadata[id] = next;
      store.index.revision += 1;
      await bumpMobileCatalogRevision(store.index.revision);
      emitMobileEvent('photos:changed', undefined);
      return next;
    },
    syncPhotos: async (sinceRevision): Promise<PhotosSyncResult> => {
      await ensureGalleryIndexed();
      const store = getMobileStoreSync();
      if (sinceRevision >= store.index.revision) {
        return { revision: store.index.revision, added: [], updated: [], removed: [] };
      }
      const added = Object.values(store.index.photos).map((photo) => {
        const hasEdits = !!store.editFlags[photo.id];
        return toPhotoSummary(photo, {
          hasEdits,
          editUpdatedAt: hasEdits ? getMobileEditUpdatedAt(photo.id) : undefined,
          metadata: store.metadata[photo.id],
        });
      });
      return { revision: store.index.revision, added, updated: [], removed: [] };
    },
    syncAiData: async (sinceRevision): Promise<AiSyncResult> => ({
      revision: sinceRevision,
      updated: [],
    }),
    revealPhoto: async () => undefined,
    openPhotoExternal: async () => undefined,
    findSimilar: async (photoId, options?: FindSimilarOptions): Promise<FindSimilarResult> => {
      await ensureGalleryIndexed();
      const store = getMobileStoreSync();
      const hashStore = await getMobileHashStore();
      const anchor = store.index.photos[photoId];
      if (!anchor || anchor.kind === 'video' || anchor.kind === 'audio') return { anchorId: photoId, matches: [] };
      const threshold = options?.threshold ?? DEFAULT_SIMILAR_THRESHOLD;

      let anchorHash = (await hashStore.getAsync(photoId, anchor))?.dhash;
      if (!anchorHash) {
        anchorHash = await dhashFromUri(anchor.assetUri);
        await hashStore.upsertAsync(photoId, { dhash: anchorHash }, {
          photoId: anchor.id,
          locationId: anchor.locationId,
          size: anchor.size,
          mtimeMs: anchor.mtimeMs,
          kind: anchor.kind,
        });
      }

      const bucketKeys = adjacentBucketKeys(dhashBucketKeyFromHex(anchorHash));
      const bucketIds = new Set(
        await hashStore.getIdsInDhashBucketsAsync(bucketKeys, [anchor.locationId]),
      );

      const matches: FindSimilarResult['matches'] = [];
      for (const candidate of Object.values(store.index.photos)) {
        if (candidate.id === photoId || candidate.kind === 'video' || candidate.kind === 'audio') continue;
        if (options?.locationIds && !options.locationIds.includes(candidate.locationId)) continue;
        if (bucketIds.size > 0 && !bucketIds.has(candidate.id)) continue;

        let hash = (await hashStore.getAsync(candidate.id, candidate))?.dhash;
        if (!hash) {
          hash = await dhashFromUri(candidate.assetUri);
          await hashStore.upsertAsync(candidate.id, { dhash: hash }, {
            photoId: candidate.id,
            locationId: candidate.locationId,
            size: candidate.size,
            mtimeMs: candidate.mtimeMs,
            kind: candidate.kind,
          });
        }
        const distance = hammingDistance(anchorHash, hash);
        if (distance <= threshold) matches.push({ id: candidate.id, distance });
      }
      await hashStore.flushAsync();
      matches.sort((a, b) => a.distance - b.distance);
      return { anchorId: photoId, matches };
    },
    pickFolder: async () => null,
    pickExportFolder: async () => null,
    createFolder: () => unsupported('Folder creation'),
    planMoveToFolder: () => unsupported('Organize'),
    planOrganize: (_options: OrganizeOptions) => unsupported('Organize'),
    applyOrganize: (_plan: OrganizePlan) => unsupported('Organize'),
    cleanupEmptyDirs: (_options: CleanupEmptyDirsOptions) => unsupported('Organize'),

    scanDupes: async (options: DupeScanOptions): Promise<DupeGroup[]> => {
      await ensureGalleryIndexed();
      dupeCancel = false;
      const store = getMobileStoreSync();
      const locationIds = options.locationIds.length > 0 ? options.locationIds : [GALLERY_LOCATION_ID];
      const mobileStore = await getMobileHashStore();
      const hashStore = wrapMobileHashStore(mobileStore);

      return findDuplicateGroups({
        hashStore,
        locationIds,
        includeSimilar: options.includeSimilar,
        threshold: options.threshold,
        onProgress: (p) => emitMobileEvent('dupes:progress', p),
        isCancelled: () => dupeCancel,
        concurrency: 2,
        runPool,
        iterateCandidates: function* () {
          for (const photo of Object.values(store.index.photos)) {
            if (!locationIds.includes(photo.locationId)) continue;
            yield {
              photoId: photo.id,
              locationId: photo.locationId,
              size: photo.size,
              mtimeMs: photo.mtimeMs,
              kind: photo.kind,
            };
          }
        },
        computeHashes: async (candidate, cached, needsSha256) => {
          const patch: { sha256?: string; dhash?: string } = {};
          const photo = store.index.photos[candidate.photoId];
          if (!photo) return patch;
          if (!cached.sha256 && needsSha256) {
            patch.sha256 = await sha256FromUri(photo.assetUri);
          }
          if (options.includeSimilar && photo.kind !== 'video' && photo.kind !== 'audio' && !cached.dhash) {
            patch.dhash = await dhashFromUri(photo.assetUri);
          }
          return patch;
        },
      });
    },
    cancelDupes: async () => {
      dupeCancel = true;
    },
    trashPhotos: async (ids: string[], _options?: import('../../shared/types').TrashOptions): Promise<TrashResult> => {
      const store = await loadMobileStore();
      const trashed: string[] = [];
      const failed: TrashResult['failed'] = [];
      const deleteItems: Array<{ assetId: string; assetUri: string }> = [];

      for (const id of ids) {
        const photo = store.index.photos[id];
        if (!photo) {
          failed.push({ id, error: 'Photo not found' });
          continue;
        }
        deleteItems.push({ assetId: photo.assetId, assetUri: photo.assetUri });
      }

      try {
        await deleteGalleryAssets(deleteItems);
        for (const id of ids) {
          if (!store.index.photos[id]) continue;
          delete store.index.photos[id];
          const hashStore = await getMobileHashStore();
          await hashStore.removeAsync(id);
          delete store.metadata[id];
          delete store.editFlags[id];
          clearMobileMediaUrl(id);
          trashed.push(id);
        }
        store.index.revision += 1;
        await Promise.all([saveIndex(store.index), saveMetadataMap(store.metadata)]);
        emitMobileEvent('photos:changed', undefined);
      } catch (err) {
        for (const id of ids) {
          failed.push({ id, error: err instanceof Error ? err.message : String(err) });
        }
      }
      return { trashed, failed };
    },

    repairImages: () => unsupported('Image repair'),
    cancelImageRepair: async () => undefined,
    straightenImages: () => unsupported('Image straighten'),
    cancelImageStraighten: async () => undefined,
    straightenPhoto: async () => ({ ok: false, status: 'failed' as const, reason: 'unsupported' }),
    hasStraightenBackup: async () => false,
    restoreStraightenBackup: async () => ({ ok: false, reason: 'unsupported' }),
    embedPhotoMetadata: () => unsupported('Metadata embed'),
    planEmbedMetadata: () => unsupported('Metadata embed'),
    embedPhotos: () => unsupported('Metadata embed'),
    cancelEmbedMetadata: async () => undefined,

    startAnalysis: (_options?: AnalyzeOptions) => unsupported('AI analysis'),
    reembedFaces: () => unsupported('AI analysis'),
    cancelAnalysis: async () => undefined,
    getPhotoAnalysis: async () => null,
    listPeopleBasic: async () => [],
    listPeople: async () => [],
    listPersonFaces: () => unsupported('People'),
    getPersonDetail: () => unsupported('People'),
    exportPerson: () => unsupported('Person export'),
    exportPhotos: () => unsupported('Photo export'),
    exportPhotosFromQuery: () => unsupported('Photo export'),
    createPerson: () => unsupported('People'),
    updatePerson: () => unsupported('People'),
    deletePerson: () => unsupported('People'),
    mergePeople: () => unsupported('People'),
    clearAllPlaceholders: () => unsupported('People'),
    assignFace: () => unsupported('People'),
    assignFacesBatch: () => unsupported('People'),
    excludeFacesFromReviewCluster: () => unsupported('People'),
    skipFacesFromReview: () => unsupported('People'),
    deleteFacesBatch: () => unsupported('People'),
    includeFacesInReview: () => unsupported('People'),
    getFaceMatchSuggestions: async () => [],
    createManualFace: () => unsupported('People'),
    deleteFace: () => unsupported('People'),
    updateFaceBox: () => unsupported('People'),
    getFaceReviewQueue: async () => ({
      faces: [],
      tags: [],
      stats: { unassignedFaces: 0, suggestedMatches: 0, pendingTags: 0, placeholderCount: 0 },
    }),
    refreshFaceReviewQueue: async () => ({
      faces: [],
      tags: [],
      stats: { unassignedFaces: 0, suggestedMatches: 0, pendingTags: 0, placeholderCount: 0 },
    }),
    previewAutoAssignPass: async () => ({ scanned: 0, wouldAssign: 0 }),
    runAutoAssignPass: async () => ({
      scanned: 0,
      assigned: 0,
      queue: {
        faces: [],
        tags: [],
        stats: { unassignedFaces: 0, suggestedMatches: 0, pendingTags: 0, placeholderCount: 0 },
      },
    }),
    getReviewQueueStats: async () => ({
      unassignedFaces: 0,
      pendingTags: 0,
      placeholderCount: 0,
      badgeCount: 0,
      queueReady: true,
    }),
    acceptSuggestedTags: () => unsupported('AI tags'),
    acceptSuggestedTagsBatch: () => unsupported('AI tags'),
    dismissSuggestedTagsBatch: () => unsupported('AI tags'),
    clearNsfwFlag: () => unsupported('AI tags'),
    getCaptionProviderStatus: async () => ({ provider: 'none' as const, available: false }),
    getAgentProviderStatus: async () => ({ provider: 'none' as const, available: false }),
    getAiCapabilityStatus: async () => ({}),
    getOllamaModels: async () => ({ models: [] }),
    synthesizeAssistantTts: async () => ({ audioBase64: '', mimeType: 'audio/mpeg' }),
    createAssistantVoiceSession: async () => ({
      clientSecret: '',
      expiresAt: 0,
      model: '',
      session: {
        instructions: '',
        tools: [],
        voice: 'eve',
        turn_detection: { type: 'server_vad' },
        audio: {
          input: { format: { type: 'audio/pcm', rate: 24000 } },
          output: { format: { type: 'audio/pcm', rate: 24000 } },
        },
      },
    }),
    runAssistantVoiceTool: async () => ({ reply: 'Unavailable on mobile' }),
    saveAssistantGeneratedImage: async () => unsupported('Save generated image'),
    startGeneration: async () => unsupported('Image generation'),
    getGenerationStatus: async () => unsupported('Image generation'),
    runAssistantChat: (request) => runMobileAssistantChat(request),
    confirmAssistantAction: (request) => confirmMobileAssistantAction(request),
    getHardwareProfile: async () => ({
      profile: { totalRamGb: 0, freeRamGb: 0, cpuCount: 0, platform: 'mobile' },
      recommendedFaceTier: 'essential' as const,
      recommendedCaptionProvider: 'none' as const,
      ollamaDetected: false,
      performanceLimits: {
        decodeConcurrency: 2,
        ioConcurrency: 2,
        analyzePhotoConcurrency: 1,
        dupeConcurrency: 2,
        repairConcurrency: 2,
        captionConcurrency: 1,
        workerConcurrency: 0,
        recommendedMaxAnalyzeParallelism: 1,
        resourcePressureScale: 1,
      },
    }),
    getModelInstallStatus: async () => ({
      faceTier: 'essential' as const,
      essentialReady: false,
      enhancedReady: false,
      clipReady: false,
      nsfwModelReady: false,
      embeddedChatReady: false,
      embeddedChatModel: EMBEDDED_GEMMA_PROFILES.mobile.label,
      embeddedChatBytes: EMBEDDED_GEMMA_PROFILES.mobile.estimatedBytes,
    }),
    getCloudFaceStatus: async () => ({
      provider: 'aws-rekognition' as const,
      available: false,
    }),
    downloadEnhancedModels: async () => ({ ok: false, error: 'unsupported' }),
    downloadNsfwModel: async () => ({ ok: false, error: 'unsupported' }),
    downloadEmbeddedChatModel: async () => preloadEmbeddedWorker(),

    getCacheStats: async () => ({
      userDataDir: '',
      categories: [],
      totalBytes: 0,
    }),
    clearCache: async () => ({ cleared: [], clearedGroups: [], freedBytes: 0 }),
    getMigrationStatus: async () => ({ migrating: false }),

    hasEdits: async (photoId) => hasMobileEdits(photoId) || !!getMobileStoreSync().editFlags[photoId],
    getEditProject: async (photoId) => getMobileEditProject(photoId),
    saveEditProject: async (payload: EditorSavePayload) => {
      const ok = await saveMobileEditProject(payload);
      const store = await loadMobileStore();
      store.editFlags[payload.project.photoId] = true;
      store.index.revision += 1;
      clearMobileMediaUrl(payload.project.photoId);
      await Promise.all([saveEditFlags(store.editFlags), saveIndex(store.index)]);
      emitMobileEvent('photos:changed', undefined);
      return ok;
    },
    revertEdits: async (photoId) => {
      const ok = await revertMobileEdits(photoId);
      const store = await loadMobileStore();
      delete store.editFlags[photoId];
      store.index.revision += 1;
      clearMobileMediaUrl(photoId);
      await Promise.all([saveEditFlags(store.editFlags), saveIndex(store.index)]);
      emitMobileEvent('photos:changed', undefined);
      return ok;
    },
    rotatePhoto: async () => unsupported('Rotate photo'),
    loadBaseImage: async (photoId) => {
      await ensureGalleryIndexed();
      const photo = getMobileStoreSync().index.photos[photoId];
      if (!photo) throw new Error('Photo not found');
      return ensureMediaBlobUrl(photoId, photo.assetUri);
    },
    readEditBaseImage: async () => null,
    readMediaImage: async () => null,
    exportImage: async (options: ExportOptions): Promise<ExportResult> => {
      await ensureGalleryIndexed();
      const photo = getMobileStoreSync().index.photos[options.photoId];
      if (!photo) throw new Error('Photo not found');
      const url = await ensureMediaBlobUrl(options.photoId, photo.assetUri);
      return { path: url, photoId: options.photoId, mode: options.mode ?? 'copy' };
    },

    onScanProgress: (cb) => subscribeMobileEvent('scan:progress', cb),
    onDupeProgress: (cb) => subscribeMobileEvent('dupes:progress', cb),
    onOrganizeProgress: (cb) => subscribeMobileEvent('organize:progress', cb),
    onAiProgress: (cb) => subscribeMobileEvent('ai:progress', cb),
    onStraightenProgress: (cb) => subscribeMobileEvent('straighten:progress', cb),
    onMetadataEmbedProgress: (cb) => subscribeMobileEvent('metadata-embed:progress', cb),
    onPhoneBackupExportProgress: (cb) => subscribeMobileEvent('phone-backup-export:progress', cb),
    onRepairProgress: (cb) => subscribeMobileEvent('repair:progress', cb),
    onPhotosChanged: (cb) => subscribeMobileEvent('photos:changed', () => cb()),
    // Mobile `api.on*` mirrors desktop IPC; OrchestrationProvider ipcBridge publishes catalog/task topics.
    onSettingsChanged: () => () => undefined,
    onReviewQueueReady: () => () => undefined,
    onReviewDelta: () => () => undefined,
    onClusterProgress: () => () => undefined,
    onAutoAssignProgress: () => () => undefined,
  };
}

// Ensure AI settings exist for type compatibility when settings are read.
void DEFAULT_AI_SETTINGS;
