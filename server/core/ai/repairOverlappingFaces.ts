import { resolvePhotoDiskPath } from '../backups/resolve';
import { normalizeAiSettings } from './aiSettingsMigration';
import type { FaceProviderContext } from './faceProvider';
import { getFacesStore } from './facesStore';
import { refreshFacesForPhoto } from '../imageStraighten';
import type { MediaManagerDeps } from '../services/deps';
import { runPool } from '../workPool';

export interface RepairOverlappingFacesResult {
  found: number;
  reset: number;
  failed: number;
  photoIds: string[];
}

export async function repairPhotosWithOverlappingFaces(
  deps: MediaManagerDeps,
  options: { iouThreshold?: number; photoIds?: string[]; includeCorrupt?: boolean } = {},
  providerCtx?: FaceProviderContext,
): Promise<RepairOverlappingFacesResult> {
  const facesStore = getFacesStore();
  const iouThreshold = options.iouThreshold ?? 0.4;
  const photoIdSet = new Set<string>();
  if (options.photoIds?.length) {
    for (const id of options.photoIds) photoIdSet.add(id);
  } else {
    for (const id of facesStore.findPhotoIdsWithOverlappingFaces(iouThreshold)) photoIdSet.add(id);
    if (options.includeCorrupt !== false) {
      for (const id of facesStore.findPhotoIdsWithCorruptFaces()) photoIdSet.add(id);
    }
  }
  const photoIds = [...photoIdSet];
  const ai = normalizeAiSettings(deps.settings.get().ai);

  let reset = 0;
  let failed = 0;

  await runPool(photoIds, 3, async (photoId) => {
    const photo = deps.index.get(photoId);
    if (!photo || photo.kind !== 'photo') {
      failed++;
      return;
    }
    try {
      const location = deps.settings.get().locations.find((l) => l.id === photo.locationId);
      const diskPath = await resolvePhotoDiskPath(photo, location);
      await refreshFacesForPhoto(deps, photo, diskPath, ai, providerCtx);
      reset++;
    } catch {
      failed++;
    }
  });

  return { found: photoIds.length, reset, failed, photoIds };
}
