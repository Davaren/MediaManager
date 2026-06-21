import type { GeoBounds, GeoMapPoint, GeoPlaceSummary, PhotoGeoSummary } from '../../../src/shared/types';
import { getLibraryDb, scheduleLibraryFlush } from '../library/libraryDb';
import { geoCacheKey, newPlaceId } from './geoUtils';
import { getGeoMapPointsFiltered } from './geoMapQuery';
import type { PlannerBuildDeps } from '../query/queryPlanner';

export interface GeoPlaceRow {
  id: string;
  cache_key: string;
  latitude: number;
  longitude: number;
  country?: string | null;
  admin_area?: string | null;
  locality?: string | null;
  display_name?: string | null;
  geocoded_at: number;
}

export function placeRowToSummary(row: GeoPlaceRow, photoCount = 0): GeoPlaceSummary {
  return {
    id: row.id,
    country: row.country ?? undefined,
    city: row.locality ?? undefined,
    displayName: row.display_name ?? undefined,
    photoCount,
  };
}

export function getPhotoGeoSummary(photoId: string): PhotoGeoSummary | undefined {
  const row = getLibraryDb()
    .prepare(
      `SELECT p.gps_latitude AS latitude, p.gps_longitude AS longitude, p.place_id,
              g.country, g.locality, g.display_name
       FROM photos p
       LEFT JOIN geo_places g ON g.id = p.place_id
       WHERE p.id = ? AND p.gps_latitude IS NOT NULL AND p.gps_longitude IS NOT NULL`,
    )
    .get(photoId) as {
    latitude: number;
    longitude: number;
    place_id?: string | null;
    country?: string | null;
    locality?: string | null;
    display_name?: string | null;
  } | undefined;
  if (!row) return undefined;
  return {
    latitude: row.latitude,
    longitude: row.longitude,
    country: row.country ?? undefined,
    city: row.locality ?? undefined,
    displayName: row.display_name ?? undefined,
    placeId: row.place_id ?? undefined,
  };
}

export function getGeoPlaceById(placeId: string): GeoPlaceRow | null {
  const row = getLibraryDb()
    .prepare('SELECT * FROM geo_places WHERE id = ?')
    .get(placeId) as GeoPlaceRow | undefined;
  return row ?? null;
}

export function getGeoPlaceByCacheKey(cacheKey: string): GeoPlaceRow | null {
  const row = getLibraryDb()
    .prepare('SELECT * FROM geo_places WHERE cache_key = ?')
    .get(cacheKey) as GeoPlaceRow | undefined;
  return row ?? null;
}

export function upsertGeoPlace(input: {
  latitude: number;
  longitude: number;
  country?: string;
  adminArea?: string;
  locality?: string;
  displayName?: string;
}): GeoPlaceRow {
  const cacheKey = geoCacheKey(input.latitude, input.longitude);
  const existing = getGeoPlaceByCacheKey(cacheKey);
  const now = Date.now();
  if (existing) {
    getLibraryDb()
      .prepare(
        `UPDATE geo_places SET
           country = COALESCE(?, country),
           admin_area = COALESCE(?, admin_area),
           locality = COALESCE(?, locality),
           display_name = COALESCE(?, display_name),
           geocoded_at = ?
         WHERE id = ?`,
      )
      .run(
        input.country ?? null,
        input.adminArea ?? null,
        input.locality ?? null,
        input.displayName ?? null,
        now,
        existing.id,
      );
    scheduleLibraryFlush();
    return getGeoPlaceById(existing.id)!;
  }

  const id = newPlaceId();
  getLibraryDb()
    .prepare(
      `INSERT INTO geo_places (id, cache_key, latitude, longitude, country, admin_area, locality, display_name, geocoded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      cacheKey,
      input.latitude,
      input.longitude,
      input.country ?? null,
      input.adminArea ?? null,
      input.locality ?? null,
      input.displayName ?? null,
      now,
    );
  scheduleLibraryFlush();
  return getGeoPlaceById(id)!;
}

export function assignPhotoPlace(photoId: string, placeId: string | null): void {
  getLibraryDb()
    .prepare('UPDATE photos SET place_id = ? WHERE id = ?')
    .run(placeId, photoId);
  scheduleLibraryFlush();
}

export function listGeoPlaces(options: {
  kind?: 'country' | 'city';
  limit?: number;
} = {}): GeoPlaceSummary[] {
  const limit = options.limit ?? 200;
  if (options.kind === 'country') {
    const rows = getLibraryDb()
      .prepare(
        `SELECT g.id, g.country, g.locality, g.display_name, COUNT(p.id) AS photo_count
         FROM geo_places g
         JOIN photos p ON p.place_id = g.id
         WHERE g.country IS NOT NULL AND g.country != ''
         GROUP BY g.country
         ORDER BY photo_count DESC, g.country COLLATE NOCASE
         LIMIT ?`,
      )
      .all(limit) as Array<{
      id: string;
      country: string;
      locality?: string | null;
      display_name?: string | null;
      photo_count: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      country: r.country,
      displayName: r.country,
      photoCount: Number(r.photo_count),
    }));
  }

  const rows = getLibraryDb()
    .prepare(
      `SELECT g.id, g.country, g.locality, g.display_name, COUNT(p.id) AS photo_count
       FROM geo_places g
       JOIN photos p ON p.place_id = g.id
       WHERE g.locality IS NOT NULL AND g.locality != ''
       GROUP BY g.locality, g.country
       ORDER BY photo_count DESC, g.locality COLLATE NOCASE
       LIMIT ?`,
    )
    .all(limit) as Array<{
    id: string;
    country?: string | null;
    locality: string;
    display_name?: string | null;
    photo_count: number;
  }>;
  return rows.map((r) => ({
    id: r.id,
    country: r.country ?? undefined,
    city: r.locality,
    displayName: r.display_name ?? r.locality,
    photoCount: Number(r.photo_count),
  }));
}

export function searchGeoPlaces(query: string, limit = 20): GeoPlaceSummary[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const pattern = `%${trimmed.replace(/[%_]/g, '')}%`;
  const rows = getLibraryDb()
    .prepare(
      `SELECT g.id, g.country, g.locality, g.display_name, COUNT(p.id) AS photo_count
       FROM geo_places g
       LEFT JOIN photos p ON p.place_id = g.id
       WHERE g.country LIKE ? COLLATE NOCASE
          OR g.locality LIKE ? COLLATE NOCASE
          OR g.display_name LIKE ? COLLATE NOCASE
       GROUP BY g.id
       ORDER BY photo_count DESC
       LIMIT ?`,
    )
    .all(pattern, pattern, pattern, limit) as Array<{
    id: string;
    country?: string | null;
    locality?: string | null;
    display_name?: string | null;
    photo_count: number;
  }>;
  return rows.map((r) => placeRowToSummary(r as GeoPlaceRow, Number(r.photo_count)));
}

export function getPhotosNeedingGeocode(limit = 500): string[] {
  const rows = getLibraryDb()
    .prepare(
      `SELECT id FROM photos
       WHERE gps_latitude IS NOT NULL AND gps_longitude IS NOT NULL AND place_id IS NULL
       LIMIT ?`,
    )
    .all(limit) as Array<{ id: string }>;
  return rows.map((r) => r.id);
}

export function getGeoMapPoints(photoIds: Iterable<string>, cap = 5000): GeoMapPoint[] {
  const idSet = new Set(photoIds);
  if (idSet.size === 0) return [];
  const placeholders = [...idSet].map(() => '?').join(',');
  const rows = getLibraryDb()
    .prepare(
      `SELECT id, gps_latitude AS latitude, gps_longitude AS longitude
       FROM photos
       WHERE id IN (${placeholders})
         AND gps_latitude IS NOT NULL AND gps_longitude IS NOT NULL
       LIMIT ?`,
    )
    .all(...idSet, cap) as Array<{ id: string; latitude: number; longitude: number }>;
  return rows.map((row) => ({
    id: row.id,
    latitude: row.latitude,
    longitude: row.longitude,
  }));
}

export { getGeoMapPointsFiltered };
export type { PlannerBuildDeps };

export function collectPlaceSearchTokens(photoId: string): string[] {
  const row = getLibraryDb()
    .prepare(
      `SELECT g.country, g.admin_area, g.locality, g.display_name
       FROM photos p
       LEFT JOIN geo_places g ON g.id = p.place_id
       WHERE p.id = ?`,
    )
    .get(photoId) as {
    country?: string | null;
    admin_area?: string | null;
    locality?: string | null;
    display_name?: string | null;
  } | undefined;
  if (!row) return [];
  return [row.country, row.admin_area, row.locality, row.display_name].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  );
}

export { type GeoBounds };
