import type { GeoSettings } from '../../../src/shared/types';
import { assignPhotoPlace, getGeoPlaceByCacheKey, upsertGeoPlace } from './geoStore';
import { geoCacheKey } from './geoUtils';
import { getLibraryDb, scheduleLibraryFlush } from '../library/libraryDb';

const DEFAULT_NOMINATIM_URL = 'https://nominatim.openstreetmap.org';
const USER_AGENT = 'MediaManager/1.0 (local photo library)';

export interface ReverseGeocodeResult {
  country?: string;
  adminArea?: string;
  locality?: string;
  displayName?: string;
}

let lastRequestMs = 0;

async function rateLimit(): Promise<void> {
  const now = Date.now();
  const wait = Math.max(0, 1100 - (now - lastRequestMs));
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequestMs = Date.now();
}

function pickAddressField(address: Record<string, string>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = address[key];
    if (value?.trim()) return value.trim();
  }
  return undefined;
}

export async function reverseGeocodeCoordinates(
  latitude: number,
  longitude: number,
  settings?: GeoSettings,
): Promise<ReverseGeocodeResult | null> {
  const baseUrl = (settings?.geoGeocodingBaseUrl?.trim() || DEFAULT_NOMINATIM_URL).replace(/\/$/, '');
  await rateLimit();
  const url = `${baseUrl}/reverse?format=jsonv2&lat=${encodeURIComponent(String(latitude))}&lon=${encodeURIComponent(String(longitude))}&zoom=14&addressdetails=1`;
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      display_name?: string;
      address?: Record<string, string>;
    };
    const address = data.address ?? {};
    const locality =
      pickAddressField(address, ['city', 'town', 'village', 'hamlet', 'municipality', 'suburb']) ??
      undefined;
    const adminArea =
      pickAddressField(address, ['state', 'region', 'county', 'province']) ?? undefined;
    const country = pickAddressField(address, ['country']) ?? undefined;
    return {
      country,
      adminArea,
      locality,
      displayName: data.display_name?.trim() || locality || country,
    };
  } catch {
    return null;
  }
}

export async function geocodePhotoPlace(
  photoId: string,
  latitude: number,
  longitude: number,
  settings?: GeoSettings,
): Promise<string | null> {
  const key = geoCacheKey(latitude, longitude);
  const cached = getGeoPlaceByCacheKey(key);
  if (cached?.display_name || cached?.locality || cached?.country) {
    assignPhotoPlace(photoId, cached.id);
    return cached.id;
  }

  const result = await reverseGeocodeCoordinates(latitude, longitude, settings);
  if (!result) return null;

  const place = upsertGeoPlace({
    latitude,
    longitude,
    country: result.country,
    adminArea: result.adminArea,
    locality: result.locality,
    displayName: result.displayName,
  });
  assignPhotoPlace(photoId, place.id);
  return place.id;
}

export function getPhotoGpsCoordinates(photoId: string): { latitude: number; longitude: number } | null {
  const row = getLibraryDb()
    .prepare('SELECT gps_latitude AS lat, gps_longitude AS lng FROM photos WHERE id = ?')
    .get(photoId) as { lat?: number | null; lng?: number | null } | undefined;
  if (row?.lat == null || row?.lng == null) return null;
  return { latitude: row.lat, longitude: row.lng };
}

export function clearStalePlaceLinks(): void {
  getLibraryDb()
    .prepare(
      `UPDATE photos SET place_id = NULL
       WHERE gps_latitude IS NULL OR gps_longitude IS NULL`,
    )
    .run();
  scheduleLibraryFlush();
}
