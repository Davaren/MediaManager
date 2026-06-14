import type { FindSimilarOptions, PhotosQueryOptions, PhotoSection, PhotoSummary } from '../../../src/shared/types';
import { listEditedPhotoIds } from '../edits';
import { findSimilarPhotos } from '../duplicates';
import { applyAiFilters, enrichSummary } from '../ai/queryFilter';
import { queryPhotos } from '../photosQuery';
import type { MediaManagerDeps } from './deps';

function paginateFlatPhotos(
  photos: PhotoSummary[],
  options: PhotosQueryOptions,
): { sections: PhotoSection[]; total: number; hasMore: boolean } {
  const total = photos.length;
  const offset = options.offset ?? 0;
  const limit = options.limit;
  if (limit === undefined) {
    return { sections: [{ title: '', photos }], total, hasMore: false };
  }
  const window = photos.slice(offset, offset + limit);
  return { sections: [{ title: '', photos: window }], total, hasMore: offset + window.length < total };
}

export class QueryService {
  constructor(private deps: MediaManagerDeps) {}

  queryPhotos(options: PhotosQueryOptions) {
    return this.buildSections(options);
  }

  async findSimilar(targetPhotoId: string, options?: FindSimilarOptions) {
    const { index } = this.deps;
    const locationIds = options?.locationIds;
    const candidateIds: string[] = [];
    if (locationIds && locationIds.length > 0) {
      for (const locationId of locationIds) {
        index.forEachByLocation(locationId, (p) => candidateIds.push(p.id));
      }
    } else {
      candidateIds.push(...index.all().map((p) => p.id));
    }
    return findSimilarPhotos(targetPhotoId, candidateIds, index, options);
  }

  buildSections(options: PhotosQueryOptions) {
    const { settings, index, metadataStore } = this.deps;
    const edited = listEditedPhotoIds();
    index.setHasEditsFn((id) => edited.has(id));
    index.setGetMetadataFn((id) => metadataStore.getForSummary(id));
    const activeLocationIds = new Set(settings.get().locations.map((l) => l.id));
    const candidates = index
      .allSummaries()
      .filter((s) => activeLocationIds.has(s.locationId));

    const enriched = candidates.map(enrichSummary);
    const filtered = applyAiFilters(enriched, options);
    const result = queryPhotos(filtered, options);
    if (Array.isArray(result) && result.length > 0 && 'photos' in result[0]!) {
      const sections = result as PhotoSection[];
      const total = sections.reduce((n, s) => n + s.photos.length, 0);
      if (options.limit !== undefined) {
        const flat = sections.flatMap((s) => s.photos);
        const paged = paginateFlatPhotos(flat, options);
        return paged;
      }
      return { sections, total, hasMore: false };
    }
    const photos = result as PhotoSummary[];
    return paginateFlatPhotos(photos, options);
  }
}
