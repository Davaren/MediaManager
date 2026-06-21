import type { PhotosQueryOptions, PhotoSummary, SectionBoundary } from '../../../../src/shared/types';
import type { PhotoIndex } from '../../store';
import { enrichWindowSummariesBatch } from '../../catalogQuery';
import { queryPhotoIdsCount, queryPhotoIdsPage } from '../../query/sqlQueryPlanner';
import type { PlannerBuildDeps } from '../../query/queryPlanner';
import type {
  PhotoQueryRepository,
  PhotoQueryPageResult,
} from '../interfaces/photoQueryRepository';
import type { MetadataRepository } from '../interfaces/metadataRepository';

const DEFAULT_PAGE = 400;

export class SqlitePhotoQueryRepository implements PhotoQueryRepository {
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
    return queryPhotoIdsPage(options, this.getDeps(), offset, limit);
  }

  queryCount(options: PhotosQueryOptions): number {
    return queryPhotoIdsCount(options, this.getDeps());
  }

  querySnapshot(options: PhotosQueryOptions) {
    const total = queryPhotoIdsCount(options, this.getDeps());
    return { total, sectionBoundaries: [] as SectionBoundary[] };
  }

  *iterateIds(options: PhotosQueryOptions, batchSize: number): Iterable<string[]> {
    const limit = Math.max(1, batchSize);
    const total = this.queryCount(options);
    for (let offset = 0; offset < total; offset += limit) {
      const { ids } = this.queryPage(options, offset, limit);
      if (ids.length === 0) break;
      yield ids;
    }
  }

  enrichSummaries(ids: string[]): Map<string, PhotoSummary> {
    return enrichWindowSummariesBatch(ids, this.index, this.metadata as Parameters<typeof enrichWindowSummariesBatch>[2]);
  }
}

export { DEFAULT_PAGE as PHOTO_QUERY_PAGE_SIZE };
