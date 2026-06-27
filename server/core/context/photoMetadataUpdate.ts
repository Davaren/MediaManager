import type { PhotoMetadata, PhotoMetadataUpdate } from '../../../src/shared/types';
import type { MetadataEmbedService } from '../services/MetadataEmbedService';
import type { QueryService } from '../services/QueryService';
import type { ScanService } from '../services/ScanService';
import type { SettingsStore } from '../store';

export interface PhotoMetadataUpdateDeps {
  settings: SettingsStore;
  scanService: ScanService;
  metadataEmbedService: MetadataEmbedService;
  queryService: QueryService;
}

export async function applyPhotoMetadataUpdate(
  deps: PhotoMetadataUpdateDeps,
  id: string,
  patch: PhotoMetadataUpdate,
): Promise<PhotoMetadata> {
  const gpsTouched =
    patch.gpsLatitude !== undefined ||
    patch.gpsLongitude !== undefined ||
    patch.gpsCleared !== undefined;
  const result = deps.scanService.updatePhotoMetadata(id, patch);
  if (deps.settings.get().embedMetadataOnSave) {
    const embed = await deps.metadataEmbedService.embedPhotoMetadata(id);
    if (embed.status === 'failed') {
      throw new Error(embed.error ?? 'Could not embed metadata in file.');
    }
  }
  deps.queryService.reindexPhoto(id);
  if (gpsTouched && deps.settings.get().geo?.geoGeocodingEnabled) {
    const { geocodePhotoIfEnabled } = await import('../geo/geocodeJob');
    void geocodePhotoIfEnabled(id, deps.settings.get().geo);
  }
  return result;
}
