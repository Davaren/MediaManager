import type { PhotoRecord, PhotoChangeScope } from '../../../../src/shared/types';
import type { PhotoIndex, HasEditsFn, GetMetadataFn, IndexChangeEntry } from '../../store';
import type { PhotoCatalogRepository, LocationCounts, IterPhotoRecordsOptions } from '../interfaces/photoCatalogRepository';
import { sortPhotosForAnalyzeNewestFirst } from '../../library/photoRowCodec';

/** Adapts PhotoIndex to PhotoCatalogRepository with scoped iteration instead of hot-path all(). */
export class InMemoryPhotoCatalogRepository implements PhotoCatalogRepository {
  constructor(private readonly index: PhotoIndex) {}

  get(id: string) {
    return this.index.get(id);
  }

  getBatch(ids: string[]) {
    if (this.index.getBatch) return this.index.getBatch(ids);
    return ids.map((id) => this.index.get(id)).filter((p): p is PhotoRecord => p != null);
  }

  count(): number {
    if ('count' in this.index && typeof (this.index as { count?: () => number }).count === 'function') {
      return (this.index as { count: () => number }).count();
    }
    return this.index.getLocationCounts().total;
  }

  countByLocation(): LocationCounts {
    return this.index.getLocationCounts();
  }

  forEachByLocation(locationId: string, fn: (record: PhotoRecord) => void) {
    this.index.forEachByLocation(locationId, fn);
  }

  getIdsByLocation(locationId: string) {
    return this.index.getIdsByLocation(locationId);
  }

  *iterPhotoRecords(batchSize: number, options?: IterPhotoRecordsOptions): Iterable<PhotoRecord[]> {
    const BATCH = Math.max(1, batchSize);
    if ('iterPhotoRecords' in this.index && typeof (this.index as { iterPhotoRecords?: (n: number, o?: IterPhotoRecordsOptions) => Iterable<PhotoRecord[]> }).iterPhotoRecords === 'function') {
      yield* (this.index as { iterPhotoRecords: (n: number, o?: IterPhotoRecordsOptions) => Iterable<PhotoRecord[]> }).iterPhotoRecords(BATCH, options);
      return;
    }
    let all = this.index.all();
    if (options?.orderBy === 'date-desc') {
      all = sortPhotosForAnalyzeNewestFirst(all);
    }
    for (let i = 0; i < all.length; i += BATCH) {
      yield all.slice(i, i + BATCH);
    }
  }

  getRevision() {
    return this.index.getRevision();
  }

  getChangesSince(sinceRevision: number): ReadonlyArray<IndexChangeEntry> {
    return this.index.getChangesSince(sinceRevision);
  }

  sync(sinceRevision: number) {
    return this.index.sync(sinceRevision);
  }

  upsert(record: PhotoRecord, skipChangelog?: boolean, changeHints?: PhotoChangeScope[]) {
    this.index.upsert(record, skipChangelog, changeHints);
  }

  remove(id: string, changeHints?: PhotoChangeScope[]) {
    this.index.remove(id, changeHints);
  }

  removeByLocation(locationId: string) {
    this.index.removeByLocation(locationId);
  }

  setHasEditsFn(fn: HasEditsFn) {
    this.index.setHasEditsFn(fn);
  }

  setGetMetadataFn(fn: GetMetadataFn) {
    this.index.setGetMetadataFn(fn);
  }

  flush() {
    this.index.flush();
  }
}
