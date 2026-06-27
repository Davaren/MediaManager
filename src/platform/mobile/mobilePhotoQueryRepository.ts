import type {
  PhotoSummary,
  PhotosQueryOptions,
  PhotosSnapshotResult,
} from '../../shared/types';
import { applyNsfwPolicyFromSettings } from '../../shared/nsfwQueryPolicy';
import type {
  PhotoQueryPageResult,
  PhotoQueryRepository,
} from '../../../server/core/repositories/interfaces/photoQueryRepository';
import { queryMobilePhotoIdsCount, queryMobilePhotoIdsPage, mobileQueryNeedsFallback } from './mobileSqlQuery';
import { mobilePhotosSnapshot, queryMobilePhotos } from './photosQuery';
import { allSummaries, type MobileStoreData, getMobileStoreSync, loadMobileStore, toPhotoSummary } from './store';
import { getMobileEditUpdatedAt } from './edits';

const DEFAULT_PAGE = 400;

/** Mobile photo query repository — SQL-backed with in-memory fallback for unsupported filters. */
export class MobilePhotoQueryRepository implements PhotoQueryRepository {
  constructor(
    private getStore: () => MobileStoreData,
    private getActiveLocationIds: () => string[],
  ) {}

  private resolveOptions(options: PhotosQueryOptions) {
    return applyNsfwPolicyFromSettings(options, this.getStore().settings);
  }

  private async useSql(options: PhotosQueryOptions): Promise<boolean> {
    const resolved = this.resolveOptions(options);
    return !mobileQueryNeedsFallback(resolved) && (options.groupBy ?? 'none') === 'none';
  }

  async queryPageAsync(
    options: PhotosQueryOptions,
    offset: number,
    limit: number,
  ): Promise<PhotoQueryPageResult> {
    const store = this.getStore();
    const activeIds = this.getActiveLocationIds();
    const resolved = this.resolveOptions(options);
    if (await this.useSql(options)) {
      return queryMobilePhotoIdsPage(resolved, activeIds, offset, limit);
    }
    const all = allSummaries(store);
    const snapshot = mobilePhotosSnapshot(all, resolved);
    return {
      ids: snapshot.sortedIds.slice(offset, offset + limit),
      total: snapshot.total,
    };
  }

  queryPage(options: PhotosQueryOptions, offset: number, limit: number): PhotoQueryPageResult {
    throw new Error('Use queryPageAsync on mobile');
  }

  async queryCountAsync(options: PhotosQueryOptions): Promise<number> {
    const store = this.getStore();
    const activeIds = this.getActiveLocationIds();
    const resolved = this.resolveOptions(options);
    if (await this.useSql(options)) {
      return queryMobilePhotoIdsCount(resolved, activeIds);
    }
    return mobilePhotosSnapshot(allSummaries(store), resolved).total;
  }

  queryCount(_options: PhotosQueryOptions): number {
    throw new Error('Use queryCountAsync on mobile');
  }

  async querySnapshotAsync(options: PhotosQueryOptions): Promise<PhotosSnapshotResult> {
    const store = this.getStore();
    const activeIds = this.getActiveLocationIds();
    const resolved = this.resolveOptions(options);
    if (await this.useSql(options)) {
      const total = await queryMobilePhotoIdsCount(resolved, activeIds);
      return { sortedIds: [], total, sectionBoundaries: [] };
    }
    const snap = mobilePhotosSnapshot(allSummaries(store), resolved);
    return {
      sortedIds: snap.sortedIds,
      total: snap.total,
      sectionBoundaries: snap.sectionBoundaries,
    };
  }

  querySnapshot(_options: PhotosQueryOptions): PhotosSnapshotResult {
    throw new Error('Use querySnapshotAsync on mobile');
  }

  async *iterateIdsAsync(
    options: PhotosQueryOptions,
    batchSize: number,
  ): AsyncIterable<string[]> {
    const limit = Math.max(1, batchSize);
    const total = await this.queryCountAsync(options);
    for (let offset = 0; offset < total; offset += limit) {
      const { ids } = await this.queryPageAsync(options, offset, limit);
      if (ids.length === 0) break;
      yield ids;
    }
  }

  *iterateIds(_options: PhotosQueryOptions, _batchSize: number): Iterable<string[]> {
    throw new Error('Use iterateIdsAsync on mobile');
  }

  enrichSummaries(ids: string[]): Map<string, PhotoSummary> {
    const store = this.getStore();
    const map = new Map<string, PhotoSummary>();
    for (const id of ids) {
      const photo = store.index.photos[id];
      if (!photo) continue;
      const hasEdits = !!store.editFlags[id];
      map.set(
        id,
        toPhotoSummary(photo, {
          hasEdits,
          editUpdatedAt: hasEdits ? getMobileEditUpdatedAt(id) : undefined,
          metadata: store.metadata[id],
        }),
      );
    }
    return map;
  }

  /** Paginated in-memory query sections for fallback path. */
  querySections(
    store: MobileStoreData,
    options: PhotosQueryOptions,
    offset: number,
    limit: number,
  ): { sections: import('../../shared/types').PhotoSection[]; total: number } {
    const all = allSummaries(store);
    const grouped = queryMobilePhotos(all, this.resolveOptions(options));
    const flat = grouped.flatMap((s) => s.photos);
    const window = flat.slice(offset, offset + limit);
    return {
      sections: [{ title: '', photos: window }],
      total: flat.length,
    };
  }
}

export function createMobilePhotoQueryRepository(
  getStore: () => MobileStoreData,
  getActiveLocationIds: () => string[],
): MobilePhotoQueryRepository {
  return new MobilePhotoQueryRepository(getStore, getActiveLocationIds);
}

export { DEFAULT_PAGE as MOBILE_PHOTO_QUERY_PAGE_SIZE };
