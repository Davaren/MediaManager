import * as path from 'path';
import { getUserDataDir } from '../paths';
import { deleteFaceCrop } from '../ai/faceCrop';
import { getFacesStore } from '../ai/facesStore';
import { revertProject } from '../edits';
import { deleteHeicCache } from '../heic';
import { deleteMotionCache } from '../motionPhotoExtract';
import { deleteVideoCache } from '../videoDisplay';
import { deleteThumbnail } from '../thumbnails';
import {
  LEGACY_FLAT_ARTIFACT_DIR_NAMES,
  locationArtifactsDir,
  rmIfExists,
  tryResolvePhotoLocationId,
} from './paths';

export function purgeLegacyFlatArtifactDirs(): void {
  const root = getUserDataDir();
  for (const name of LEGACY_FLAT_ARTIFACT_DIR_NAMES) {
    rmIfExists(path.join(root, name));
  }
}

export function purgeLocationFileArtifactsSync(locationId: string): void {
  rmIfExists(locationArtifactsDir(locationId));
}

/** Remove per-photo file caches. No SQLite deletes. */
export function purgePhotoFileArtifacts(photoId: string, locationId?: string): void {
  const locId = tryResolvePhotoLocationId(photoId, locationId);
  if (!locId) return;
  deleteThumbnail(photoId, locId);
  deleteHeicCache(photoId, locId);
  deleteMotionCache(photoId, locId);
  deleteVideoCache(photoId, locId);
  revertProject(photoId, locId);

  const facesStore = getFacesStore();
  for (const face of facesStore.getByPhoto(photoId)) {
    deleteFaceCrop(face.id, locId);
  }
}

export function purgePhotoFileArtifactsBatch(
  photoIds: Iterable<string>,
  locationIdFor?: (photoId: string) => string | undefined,
): void {
  for (const photoId of photoIds) {
    purgePhotoFileArtifacts(photoId, locationIdFor?.(photoId));
  }
}
