import type { MetadataStoreSqlite } from '../../library/metadataStoreSqlite';
import type {
  MetadataBackfillFilter,
  MetadataRepository,
} from '../interfaces/metadataRepository';

export class SqliteMetadataRepository implements MetadataRepository {
  constructor(private readonly store: MetadataStoreSqlite) {}

  get(photoId: string) {
    return this.store.get(photoId);
  }

  getForSummary(photoId: string) {
    return this.store.getForSummary(photoId);
  }

  getBatch(photoIds: string[]) {
    return this.store.getBatch(photoIds);
  }

  update(photoId: string, patch: import('../../../../src/shared/types').PhotoMetadataUpdate, options?: { treatDateAsUser?: boolean }) {
    return this.store.update(photoId, patch, options);
  }

  delete(photoId: string) {
    this.store.delete(photoId);
  }

  rekey(oldId: string, newId: string) {
    this.store.rekey(oldId, newId);
  }

  flush() {
    this.store.flush();
  }

  *iterBackfillCandidates(filter: MetadataBackfillFilter, batchSize: number) {
    yield* this.store.iterBackfillCandidates(filter, batchSize);
  }

  backfillMissingDateTaken(photos: import('../../../../src/shared/types').PhotoRecord[]) {
    return this.store.backfillMissingDateTaken(photos);
  }

  backfillIncorrectDateTaken(
    photos: import('../../../../src/shared/types').PhotoRecord[],
    locationPathById: ReadonlyMap<string, string>,
  ) {
    return this.store.backfillIncorrectDateTaken(photos, locationPathById);
  }
}
