import type { GeoSettings } from '../../../src/shared/types';
import { getPhotosNeedingGeocode } from './geoStore';
import { geocodePhotoPlace, getPhotoGpsCoordinates } from './reverseGeocode';
import { rebuildPhotoSearch } from '../library/queryIndex';

export interface GeocodeJobProgress {
  phase: 'running' | 'done' | 'cancelled' | 'error';
  total: number;
  processed: number;
  error?: string;
}

let running = false;
let cancelRequested = false;

export function cancelGeocodeJob(): void {
  cancelRequested = true;
}

export function isGeocodeJobRunning(): boolean {
  return running;
}

export async function runGeocodeJob(
  settings: GeoSettings | undefined,
  onProgress?: (progress: GeocodeJobProgress) => void,
): Promise<GeocodeJobProgress> {
  if (running) {
    return { phase: 'error', total: 0, processed: 0, error: 'Geocoding already running' };
  }
  if (!settings?.geoGeocodingEnabled) {
    return { phase: 'done', total: 0, processed: 0 };
  }

  running = true;
  cancelRequested = false;
  let processed = 0;

  try {
    while (!cancelRequested) {
      const batch = getPhotosNeedingGeocode(50);
      if (batch.length === 0) break;
      for (const photoId of batch) {
        if (cancelRequested) break;
        const coords = getPhotoGpsCoordinates(photoId);
        if (!coords) continue;
        await geocodePhotoPlace(photoId, coords.latitude, coords.longitude, settings);
        rebuildPhotoSearch(photoId);
        processed++;
        onProgress?.({ phase: 'running', total: processed + batch.length, processed });
      }
    }
    return {
      phase: cancelRequested ? 'cancelled' : 'done',
      total: processed,
      processed,
    };
  } catch (err) {
    return {
      phase: 'error',
      total: processed,
      processed,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    running = false;
    cancelRequested = false;
  }
}

export async function geocodePhotoIfEnabled(
  photoId: string,
  settings: GeoSettings | undefined,
): Promise<void> {
  if (!settings?.geoGeocodingEnabled) return;
  const coords = getPhotoGpsCoordinates(photoId);
  if (!coords) return;
  await geocodePhotoPlace(photoId, coords.latitude, coords.longitude, settings);
  rebuildPhotoSearch(photoId);
}
