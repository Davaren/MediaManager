import type { GeoMapPoint, PhotosQueryOptions } from '../../../src/shared/types';
import { getLibraryDb } from '../library/libraryDb';
import { tryBuildFilterWhere } from '../query/sqlFilterWhere';
import type { PlannerBuildDeps } from '../query/queryPlanner';

export function getGeoMapPointsFiltered(
  options: PhotosQueryOptions,
  deps: PlannerBuildDeps,
  cap = 5000,
): GeoMapPoint[] {
  const where = tryBuildFilterWhere(options, deps);
  if (where.fallback) return [];

  const rows = getLibraryDb()
    .prepare(
      `SELECT p.id, p.gps_latitude AS latitude, p.gps_longitude AS longitude
       FROM photos p
       WHERE ${where.sql}
         AND p.gps_latitude IS NOT NULL AND p.gps_longitude IS NOT NULL
       LIMIT ?`,
    )
    .all(...where.params, cap) as Array<{ id: string; latitude: number; longitude: number }>;

  return rows.map((row) => ({
    id: String(row.id),
    latitude: row.latitude,
    longitude: row.longitude,
  }));
}
