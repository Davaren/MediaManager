import type { PhotoMetadata, PhotoMetadataUpdate, PhotoRecord } from '../../../../src/shared/types';

export type MetadataBackfillFilter = 'missing-date' | 'all';

export interface MetadataRepository {
  get(photoId: string): PhotoMetadata | null;
  getForSummary(photoId: string): PhotoMetadata | undefined;
  getBatch(photoIds: string[]): Map<string, PhotoMetadata>;
  update(photoId: string, patch: PhotoMetadataUpdate): PhotoMetadata;
  delete(photoId: string): void;
  rekey(oldId: string, newId: string): void;
  flush(): void;
  /** Photos needing date-taken backfill — scoped, batched iteration. */
  iterBackfillCandidates(
    filter: MetadataBackfillFilter,
    batchSize: number,
  ): Iterable<Array<{ photo: PhotoRecord; metadata: PhotoMetadata | null }>>;
  backfillMissingDateTaken(photos: PhotoRecord[]): number;
  backfillIncorrectDateTaken(
    photos: PhotoRecord[],
    locationPathById: ReadonlyMap<string, string>,
  ): number;
}
