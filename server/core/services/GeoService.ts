import type {
  GeoMapPoint,
  GeoPlaceSummary,
  GeoSettings,
  PhotosQueryOptions,
} from '../../../src/shared/types';
import { listGeoPlaces, getGeoMapPoints, getGeoMapPointsFiltered, searchGeoPlaces } from '../geo/geoStore';
import { runGeocodeJob, cancelGeocodeJob, isGeocodeJobRunning } from '../geo/geocodeJob';
import { rerunGpsBackfill } from '../library/gpsBackfill';
import { resolveCandidateIds, materializeCandidates } from '../query/queryPlanner';
import { tryBuildFilterWhere } from '../query/sqlFilterWhere';
import type { MediaManagerDeps } from './deps';
import { QueryService } from './QueryService';

export class GeoService {
  constructor(
    private deps: MediaManagerDeps,
    private queryService: QueryService,
  ) {}

  listPlaces(options: { kind?: 'country' | 'city'; limit?: number } = {}): GeoPlaceSummary[] {
    return listGeoPlaces(options);
  }

  searchPlaces(query: string, limit = 20): GeoPlaceSummary[] {
    return searchGeoPlaces(query, limit);
  }

  getMapPoints(options: PhotosQueryOptions, cap = 5000): GeoMapPoint[] {
    const deps = this.queryService.getPlannerDeps();
    const where = tryBuildFilterWhere(options, deps);
    if (!where.fallback) {
      return getGeoMapPointsFiltered(options, deps, cap);
    }
    const candidateIds = resolveCandidateIds(options, deps);
    const records = materializeCandidates(candidateIds, options, deps);
    return getGeoMapPoints(records.map((r) => r.id), cap);
  }

  async startGeocodeJob(onProgress?: (progress: unknown) => void): Promise<unknown> {
    const settings = this.deps.settings.get().geo;
    return runGeocodeJob(settings, onProgress as Parameters<typeof runGeocodeJob>[1]);
  }

  cancelGeocodeJob(): void {
    cancelGeocodeJob();
  }

  isGeocodeJobRunning(): boolean {
    return isGeocodeJobRunning();
  }

  async rerunGpsBackfill(): Promise<number> {
    return rerunGpsBackfill();
  }

  updateGeoSettings(patch: Partial<GeoSettings>): GeoSettings {
    const settings = this.deps.settings.get();
    const geo: GeoSettings = { ...settings.geo, ...patch };
    this.deps.settings.update({ geo });
    if (geo.geoGeocodingEnabled) {
      void this.startGeocodeJob();
    }
    return geo;
  }
}
