import type {
  PhotoSummary,
  PhotosQueryOptions,
  PhotosSnapshotResult,
} from '../../../../src/shared/types';

export interface PhotoQueryPageResult {
  ids: string[];
  total: number;
}

/** Unified library query entry point — no storage branching in services. */
export interface PhotoQueryRepository {
  queryPage(
    options: PhotosQueryOptions,
    offset: number,
    limit: number,
  ): PhotoQueryPageResult;
  queryCount(options: PhotosQueryOptions): number;
  querySnapshot(options: PhotosQueryOptions): PhotosSnapshotResult;
  /** Paginated ID resolution for export/embed — never materializes full sortedIds. */
  iterateIds(options: PhotosQueryOptions, batchSize: number): Iterable<string[]>;
  enrichSummaries(ids: string[]): Map<string, PhotoSummary>;
}
