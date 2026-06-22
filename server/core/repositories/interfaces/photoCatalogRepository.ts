import type {
  PhotoChangeScope,
  PhotoRecord,
  PhotosSyncResult,
} from '../../../../src/shared/types';
import type { HasEditsFn, GetMetadataFn, IndexChangeEntry } from '../../store';

import type { PhotoRecordOrderBy } from '../../library/photoRowCodec';

export type { PhotoRecordOrderBy } from '../../library/photoRowCodec';

export interface IterPhotoRecordsOptions {
  orderBy?: PhotoRecordOrderBy;
}

export interface LocationCounts {
  total: number;
  byLocation: Record<string, number>;
}

/** Catalog access without full-library materialization on hot paths. */
export interface PhotoCatalogRepository {
  get(id: string): PhotoRecord | undefined;
  getBatch(ids: string[]): PhotoRecord[];
  count(): number;
  countByLocation(): LocationCounts;
  forEachByLocation(locationId: string, fn: (record: PhotoRecord) => void): void;
  getIdsByLocation(locationId: string): string[];
  /** Paginated catalog walk for maintenance jobs. */
  iterPhotoRecords(batchSize: number, options?: IterPhotoRecordsOptions): Iterable<PhotoRecord[]>;
  getRevision(): number;
  getChangesSince(sinceRevision: number): ReadonlyArray<IndexChangeEntry>;
  sync(sinceRevision: number): PhotosSyncResult;
  upsert(record: PhotoRecord, skipChangelog?: boolean, changeHints?: PhotoChangeScope[]): void;
  remove(id: string, changeHints?: PhotoChangeScope[]): void;
  removeByLocation(locationId: string): void;
  setHasEditsFn(fn: HasEditsFn): void;
  setGetMetadataFn(fn: GetMetadataFn): void;
  flush(): void;
}
