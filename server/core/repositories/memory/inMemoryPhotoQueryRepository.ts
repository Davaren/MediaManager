import type { PhotosQueryOptions, PhotoSummary } from '../../../../src/shared/types';
import { sectionsForWindow } from '../../../../src/shared/sectionLayout';
import type { PhotoIndex } from '../../store';
import { buildQuerySnapshot } from '../../querySnapshot';
import { enrichWindowSummariesBatch } from '../../catalogQuery';
import type { PlannerBuildDeps } from '../../query/queryPlanner';
import type {
  PhotoQueryRepository,
  PhotoQueryPageResult,
} from '../interfaces/photoQueryRepository';
import type { MetadataRepository } from '../interfaces/metadataRepository';

const DEFAULT_PAGE = 400;

export class InMemoryPhotoQueryRepository implements PhotoQueryRepository {
  constructor(
    private getDeps: () => PlannerBuildDeps,
    private index: PhotoIndex,
    private metadata: MetadataRepository,
  ) {}

  queryPage(
    options: PhotosQueryOptions,
    offset: number,
    limit: number,
  ): PhotoQueryPageResult {
    const snapshot = buildQuerySnapshot(options, this.getDeps());
    const ids = snapshot.sortedIds.slice(offset, offset + limit);
    return { ids, total: snapshot.total };
  }

  queryCount(options: PhotosQueryOptions): number {
    return buildQuerySnapshot(options, this.getDeps(), { countOnly: true }).total;
  }

  querySnapshot(options: PhotosQueryOptions) {
    const snapshot = buildQuerySnapshot(options, this.getDeps());
    return {
      total: snapshot.total,
      sectionBoundaries: snapshot.sectionBoundaries,
      sortedIds: snapshot.sortedIds,
    };
  }

  *iterateIds(options: PhotosQueryOptions, batchSize: number): Iterable<string[]> {
    const limit = Math.max(1, batchSize);
    const snapshot = buildQuerySnapshot(options, this.getDeps());
    for (let offset = 0; offset < snapshot.sortedIds.length; offset += limit) {
      const chunk = snapshot.sortedIds.slice(offset, offset + limit);
      if (chunk.length === 0) break;
      yield chunk;
    }
  }

  enrichSummaries(ids: string[]): Map<string, PhotoSummary> {
    return enrichWindowSummariesBatch(ids, this.index, this.metadata as Parameters<typeof enrichWindowSummariesBatch>[2]);
  }

  /** Build grouped sections for legacy in-memory groupBy queries. */
  sectionsForWindow(
    options: PhotosQueryOptions,
    offset: number,
    limit: number,
  ): import('../../../../src/shared/types').PhotoSection[] {
    const snapshot = buildQuerySnapshot(options, this.getDeps());
    const windowIds = snapshot.sortedIds.slice(offset, offset + limit);
    const summaries = this.enrichSummaries(windowIds);
    return sectionsForWindow(
      snapshot.sortedIds,
      summaries,
      snapshot.sectionBoundaries,
      offset,
      limit,
      options.groupBy ?? 'none',
    );
  }
}

export { DEFAULT_PAGE as PHOTO_QUERY_PAGE_SIZE };
