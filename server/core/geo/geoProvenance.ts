import type { PhotoMetadata } from '../../../src/shared/types';
import { isValidGpsCoordinate, normalizeGps } from './geoUtils';

export type GeoProvenance = 'user' | 'exif' | 'ios_photos_db';

export interface GeoCoordinates {
  latitude: number;
  longitude: number;
}

export interface GeoCandidate extends GeoCoordinates {
  provenance: GeoProvenance;
}

const PROVENANCE_RANK: Record<GeoProvenance, number> = {
  user: 3,
  exif: 2,
  ios_photos_db: 1,
};

export function geoProvenanceRank(provenance: GeoProvenance): number {
  return PROVENANCE_RANK[provenance] ?? 0;
}

export function shouldUpgradeGeoProvenance(
  current: GeoProvenance,
  next: GeoProvenance,
): boolean {
  return geoProvenanceRank(next) >= geoProvenanceRank(current);
}

export interface EffectiveGeoInput {
  metadata?: PhotoMetadata | null;
  exifGps?: GeoCoordinates | null;
  iosGps?: GeoCoordinates | null;
  currentProvenance?: GeoProvenance;
  /** When true, metadata explicitly cleared GPS (user removed coordinates). */
  gpsCleared?: boolean;
}

function coordsFromMetadata(metadata?: PhotoMetadata | null): GeoCoordinates | null {
  if (!metadata) return null;
  if (metadata.gpsCleared) return null;
  const { gpsLatitude, gpsLongitude } = metadata;
  if (!isValidGpsCoordinate(gpsLatitude, gpsLongitude)) return null;
  return normalizeGps(gpsLatitude!, gpsLongitude!);
}

/** Resolve effective GPS coordinates using provenance priority chain. */
export function resolveEffectiveGeo(input: EffectiveGeoInput): GeoCandidate | null {
  if (input.gpsCleared || input.metadata?.gpsCleared) return null;

  const userCoords = coordsFromMetadata(input.metadata);
  if (userCoords && input.metadata?.updatedAt) {
    return { ...userCoords, provenance: 'user' };
  }

  if (
    input.currentProvenance === 'user' &&
    !userCoords &&
    !input.metadata?.gpsCleared &&
    !input.gpsCleared
  ) {
    return null;
  }

  if (userCoords) {
    const src = input.currentProvenance ?? 'exif';
    if (src === 'user' || geoProvenanceRank(src) >= geoProvenanceRank('exif')) {
      return { ...userCoords, provenance: src === 'user' ? 'user' : src };
    }
  }

  const chain: Array<{ coords: GeoCoordinates; provenance: GeoProvenance } | undefined> = [
    input.exifGps && isValidGpsCoordinate(input.exifGps.latitude, input.exifGps.longitude)
      ? { coords: normalizeGps(input.exifGps.latitude, input.exifGps.longitude), provenance: 'exif' }
      : undefined,
    input.iosGps && isValidGpsCoordinate(input.iosGps.latitude, input.iosGps.longitude)
      ? { coords: normalizeGps(input.iosGps.latitude, input.iosGps.longitude), provenance: 'ios_photos_db' }
      : undefined,
  ];

  for (const candidate of chain) {
    if (!candidate) continue;
    if (
      input.currentProvenance &&
      input.currentProvenance !== 'user' &&
      !shouldUpgradeGeoProvenance(input.currentProvenance, candidate.provenance)
    ) {
      continue;
    }
    return { ...candidate.coords, provenance: candidate.provenance };
  }

  return userCoords ? { ...userCoords, provenance: 'user' } : null;
}
