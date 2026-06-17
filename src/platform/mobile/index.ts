import type { MediaManagerApi } from '../../shared/api.types';
import { API_ROUTE_MANIFEST } from '../../shared/routes';
import type {
  AnalyzeOptions,
  AiSyncResult,
  DupeGroup,
  DupeProgress,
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
  PhotoMetadata,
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
import { dhashFromUri, hammingDistance, sha256FromUri } from './dupes';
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
import { queryMobilePhotos, mobilePhotosSnapshot } from './photosQuery';
import {
  allSummaries,
  backfillMobileDateTaken,
  getMobileStoreSync,
  loadMobileStore,
  saveEditFlags,
  saveHashes,
  saveIndex,
  saveMetadataMap,
  saveSettings,
  toPhotoSummary,
} from './store';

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

async function ensureGalleryIndexed(): Promise<void> {
  const store = await loadMobileStore();
  const hasGallery = store.settings.locations.some((l) => l.id === GALLERY_LOCATION_ID);
  if (!hasGallery) {
    store.settings.locations = [galleryLocation(), ...store.settings.locations];
    await saveSettings(store.settings);
  }
  if (Object.keys(store.index.photos).length > 0) {
    if (backfillMobileDateTaken(store)) {
      await saveMetadataMap(store.metadata);
    }
    return;
  }

  const location = store.settings.locations.find((l) => l.id === GALLERY_LOCATION_ID) ?? galleryLocation();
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
}

// Route manifest documents the full desktop/web API surface; mobile keeps explicit stubs below.
void API_ROUTE_MANIFEST;

export function createMobileApi(): MediaManagerApi {
  return {
    getSettings: async () => {
      await ensureGalleryIndexed();
      return getMobileStoreSync().settings;
    },
    setTheme: async (theme: ThemePreference) => {
      const store = await loadMobileStore();
      store.settings.theme = theme;
      await saveSettings(store.settings);
      return store.settings;
    },
    updateAiSettings: async () => getMobileStoreSync().settings,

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
          delete store.hashes[photoId];
          if (purgeArtifacts) {
            delete store.metadata[photoId];
            delete store.editFlags[photoId];
            clearMobileMediaUrl(photoId);
          }
        }
      }
      store.index.revision += 1;
      const saves = [saveSettings(store.settings), saveIndex(store.index), saveHashes(store.hashes)];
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
    getPhoneCalendarEvents: () => unsupported('Phone browser'),
    getPhoneNotes: () => unsupported('Phone browser'),
    getPhoneMail: () => unsupported('Phone browser'),
    getPhoneBrowserHistory: () => unsupported('Phone browser'),
    getPhotoMessageLink: async () => null,
    downloadBackupPhotos: () => unsupported('Backup download'),
    exportPhoneBackup: () => unsupported('Backup export'),

    queryPhotos: async (options: PhotosQueryOptions): Promise<PhotosQueryResult> => {
      await ensureGalleryIndexed();
      const all = allSummaries(getMobileStoreSync());
      const snapshot = mobilePhotosSnapshot(all, options);
      const offset = options.offset ?? 0;
      const limit = options.limit ?? snapshot.total;
      const windowIds = snapshot.sortedIds.slice(offset, offset + limit);
      const idSet = new Set(windowIds);
      const grouped = queryMobilePhotos(all, options);
      const flat = grouped.flatMap((s) => s.photos).filter((p) => idSet.has(p.id));
      const order = new Map(windowIds.map((id, i) => [id, i]));
      flat.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
      return {
        sections: [{ title: '', photos: flat }],
        total: snapshot.total,
        hasMore: offset + flat.length < snapshot.total,
        offset,
        sectionBoundaries: snapshot.sectionBoundaries,
      };
    },
    queryPhotosSnapshot: async (options: PhotosQueryOptions) => {
      await ensureGalleryIndexed();
      const all = allSummaries(getMobileStoreSync());
      return mobilePhotosSnapshot(all, options);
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
      const next: PhotoMetadata = {
        ...existing,
        updatedAt: Date.now(),
      };
      if (patch.caption !== undefined) next.caption = patch.caption;
      if (patch.tags !== undefined) next.tags = patch.tags;
      if (patch.notes !== undefined) next.notes = patch.notes;
      if (patch.rating === null) delete next.rating;
      else if (patch.rating !== undefined) next.rating = patch.rating;
      if (patch.dateTakenMs === null) delete next.dateTakenMs;
      else if (patch.dateTakenMs !== undefined) next.dateTakenMs = patch.dateTakenMs;
      store.metadata[id] = next;
      store.index.revision += 1;
      await Promise.all([saveMetadataMap(store.metadata), saveIndex(store.index)]);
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
      const anchor = store.index.photos[photoId];
      if (!anchor || anchor.kind === 'video' || anchor.kind === 'audio') return { anchorId: photoId, matches: [] };
      const threshold = options?.threshold ?? DEFAULT_SIMILAR_THRESHOLD;
      const anchorHash = store.hashes[photoId]?.dhash ?? (await dhashFromUri(anchor.assetUri));
      store.hashes[photoId] = { ...store.hashes[photoId], dhash: anchorHash };
      await saveHashes(store.hashes);

      const matches: FindSimilarResult['matches'] = [];
      for (const candidate of Object.values(store.index.photos)) {
        if (candidate.id === photoId || candidate.kind === 'video' || candidate.kind === 'audio') continue;
        if (options?.locationIds && !options.locationIds.includes(candidate.locationId)) continue;
        const hash = store.hashes[candidate.id]?.dhash ?? (await dhashFromUri(candidate.assetUri));
        store.hashes[candidate.id] = { ...store.hashes[candidate.id], dhash: hash };
        const distance = hammingDistance(anchorHash, hash);
        if (distance <= threshold) matches.push({ id: candidate.id, distance });
      }
      await saveHashes(store.hashes);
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
      const photos = Object.values(store.index.photos).filter((p) =>
        options.locationIds.includes(p.locationId),
      );
      const total = photos.length;
      let done = 0;
      const hashed: Array<{ id: string; sha256?: string; dhash?: string; kind: string }> = [];

      for (const photo of photos) {
        if (dupeCancel) break;
        const cached = store.hashes[photo.id] ?? {};
        const entry = { ...cached };
        if (!entry.sha256) entry.sha256 = await sha256FromUri(photo.assetUri);
        if (options.includeSimilar && photo.kind !== 'video' && !entry.dhash) {
          entry.dhash = await dhashFromUri(photo.assetUri);
        }
        store.hashes[photo.id] = entry;
        hashed.push({ id: photo.id, sha256: entry.sha256, dhash: entry.dhash, kind: photo.kind });
        done++;
        const progress: DupeProgress = { phase: 'hashing', done, total, workTotal: total, workDone: done };
        emitMobileEvent('dupes:progress', progress);
      }
      await saveHashes(store.hashes);

      const groups: DupeGroup[] = [];
      const bySha = new Map<string, string[]>();
      for (const item of hashed) {
        if (!item.sha256) continue;
        const list = bySha.get(item.sha256) ?? [];
        list.push(item.id);
        bySha.set(item.sha256, list);
      }
      for (const [sha, ids] of bySha) {
        if (ids.length > 1) groups.push({ id: `exact-${sha.slice(0, 12)}`, type: 'exact', photoIds: ids });
      }

      if (options.includeSimilar) {
        const similarCandidates = hashed.filter((p) => p.dhash && p.kind !== 'video');
        const used = new Set<string>();
        for (let i = 0; i < similarCandidates.length; i++) {
          const anchor = similarCandidates[i];
          if (used.has(anchor.id)) continue;
          const cluster = [anchor.id];
          for (let j = i + 1; j < similarCandidates.length; j++) {
            const other = similarCandidates[j];
            if (hammingDistance(anchor.dhash!, other.dhash!) <= options.threshold) {
              cluster.push(other.id);
              used.add(other.id);
            }
          }
          if (cluster.length > 1) {
            cluster.forEach((id) => used.add(id));
            groups.push({ id: `similar-${anchor.id.slice(0, 8)}`, type: 'similar', photoIds: cluster });
          }
        }
      }

      emitMobileEvent('dupes:progress', { phase: 'done', done: total, total });
      return groups;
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
          delete store.hashes[id];
          delete store.metadata[id];
          delete store.editFlags[id];
          clearMobileMediaUrl(id);
          trashed.push(id);
        }
        store.index.revision += 1;
        await Promise.all([saveIndex(store.index), saveHashes(store.hashes), saveMetadataMap(store.metadata)]);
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

    startAnalysis: (_options?: AnalyzeOptions) => unsupported('AI analysis'),
    reembedFaces: () => unsupported('AI analysis'),
    cancelAnalysis: async () => undefined,
    getPhotoAnalysis: async () => null,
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
    createManualFace: () => unsupported('People'),
    deleteFace: () => unsupported('People'),
    updateFaceBox: () => unsupported('People'),
    getFaceReviewQueue: async () => ({
      faces: [],
      tags: [],
      stats: { unassignedFaces: 0, suggestedMatches: 0, pendingTags: 0, placeholderCount: 0 },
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
    getCaptionProviderStatus: async () => ({ provider: 'none' as const, available: false }),
    getAgentProviderStatus: async () => ({ provider: 'none' as const, available: false }),
    runAssistantChat: () => unsupported('Library Assistant'),
    confirmAssistantAction: () => unsupported('Library Assistant'),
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
    }),
    getCloudFaceStatus: async () => ({
      provider: 'aws-rekognition' as const,
      available: false,
    }),
    downloadEnhancedModels: async () => ({ ok: false, error: 'unsupported' }),

    getCacheStats: async () => ({
      userDataDir: '',
      categories: [],
      totalBytes: 0,
    }),
    clearCache: async () => ({ cleared: [], clearedGroups: [], freedBytes: 0 }),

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
    onRepairProgress: (cb) => subscribeMobileEvent('repair:progress', cb),
    onPhotosChanged: (cb) => subscribeMobileEvent('photos:changed', () => cb()),
    onReviewQueueReady: () => () => undefined,
    onReviewDelta: () => () => undefined,
    onClusterProgress: () => () => undefined,
  };
}

// Ensure AI settings exist for type compatibility when settings are read.
void DEFAULT_AI_SETTINGS;
