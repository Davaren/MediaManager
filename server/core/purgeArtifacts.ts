import { getAnalysisStore } from './ai/analysisStore';
import { deleteFaceCrop } from './ai/faceCrop';
import { getFacesStore } from './ai/facesStore';
import { revertProject } from './edits';
import { deleteHeicCache } from './heic';
import type { MetadataStore } from './metadata';
import { deleteThumbnail } from './thumbnails';

/** Remove per-photo caches and derived data without deleting the source file. */
export function purgePhotoArtifacts(photoId: string, metadataStore: MetadataStore): void {
  const facesStore = getFacesStore();
  for (const face of facesStore.getByPhoto(photoId)) {
    deleteFaceCrop(face.id);
  }
  deleteThumbnail(photoId);
  deleteHeicCache(photoId);
  revertProject(photoId);
  metadataStore.delete(photoId);
  getAnalysisStore().delete(photoId);
  facesStore.deleteForPhoto(photoId);
}
