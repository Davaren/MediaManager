import type { PhotoRecord, PhotoChangeScope } from '../../../../src/shared/types';
import type { PhotoIndex, HasEditsFn, GetMetadataFn, IndexChangeEntry } from '../../store';
import type { PhotoCatalogRepository, LocationCounts, IterPhotoRecordsOptions } from '../interfaces/photoCatalogRepository';

/** Adapts PhotoIndexSqlite (or any PhotoIndex) to PhotoCatalogRepository. */
export class SqlitePhotoCatalogRepository implements PhotoCatalogRepository {
  constructor(private readonly index: PhotoIndex & {
    count?: () => number;
    iterPhotoRecords?: (batchSize: number, options?: IterPhotoRecordsOptions) => Iterable<PhotoRecord[]>;
  }) {}

  get(id: string) {
    return this.index.get(id);
  }

  getBatch(ids: string[]) {
    return this.index.getBatch?.(ids) ?? ids.map((id) => this.index.get(id)).filter((p): p is PhotoRecord => p != null);
  }

  count(): number {
    if (typeof this.index.count === 'function') return this.index.count();
    return this.index.getLocationCounts().total;
  }

  countByLocation() {
    return this.index.getLocationCounts();
  }

  forEachByLocation(locationId: string, fn: (record: PhotoRecord) => void) {
    this.index.forEachByLocation(locationId, fn);
  }

  getIdsByLocation(locationId: string) {
    return this.index.getIdsByLocation(locationId);
  }

  *iterPhotoRecords(batchSize: number, options?: IterPhotoRecordsOptions) {
    if (typeof this.index.iterPhotoRecords === 'function') {
      yield* this.index.iterPhotoRecords(batchSize, options);
      return;
    }
    const BATCH = Math.max(1, batchSize);
    const all = this.index.all();
    for (let i = 0; i < all.length; i += BATCH) {
      yield all.slice(i, i + BATCH);
    }
  }

  getRevision() {
    return this.index.getRevision();
  }

  getChangesSince(sinceRevision: number) {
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

  setHasEditsFn(fn: import('../../store').HasEditsFn) {
    this.index.setHasEditsFn(fn);
  }

  setGetMetadataFn(fn: import('../../store').GetMetadataFn) {
    this.index.setGetMetadataFn(fn);
  }

  flush() {
    this.index.flush();
  }
}
