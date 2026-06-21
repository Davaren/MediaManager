import type {
  PhotoMetadata,
  PhotoMetadataUpdate,
  PhotoRecord,
} from '../../../../src/shared/types';
import { shouldPopulateDateTaken } from '../../../../src/shared/photoDate';
import type {
  MetadataBackfillFilter,
  MetadataRepository,
} from '../interfaces/metadataRepository';
import type { PhotoCatalogRepository } from '../interfaces/photoCatalogRepository';

export type InMemoryMetadataStore = {
  get(photoId: string): PhotoMetadata | null;
  getForSummary?(photoId: string): PhotoMetadata | undefined;
  getBatch?(photoIds: string[]): Map<string, PhotoMetadata>;
  update(photoId: string, patch: PhotoMetadataUpdate): PhotoMetadata;
  delete?(photoId: string): void;
  rekey?(oldId: string, newId: string): void;
  flush?(): void;
  backfillMissingDateTaken?(photos: PhotoRecord[]): number;
  backfillIncorrectDateTaken?(
    photos: PhotoRecord[],
    locationPathById: ReadonlyMap<string, string>,
  ): number;
};

/** In-memory metadata map with batched reads — no per-id tag queries. */
export class InMemoryMetadataRepository implements MetadataRepository {
  constructor(
    private readonly metadataById: Record<string, PhotoMetadata>,
    private readonly catalog: PhotoCatalogRepository,
    private readonly persist?: InMemoryMetadataStore,
  ) {}

  get(photoId: string): PhotoMetadata | null {
    if (this.persist) return this.persist.get(photoId);
    return this.metadataById[photoId] ?? null;
  }

  getForSummary(photoId: string): PhotoMetadata | undefined {
    if (this.persist?.getForSummary) return this.persist.getForSummary(photoId);
    return this.get(photoId) ?? undefined;
  }

  getBatch(photoIds: string[]): Map<string, PhotoMetadata> {
    if (this.persist?.getBatch) return this.persist.getBatch(photoIds);
    const result = new Map<string, PhotoMetadata>();
    for (const id of photoIds) {
      const meta = this.metadataById[id];
      if (meta) result.set(id, meta);
    }
    return result;
  }

  update(photoId: string, patch: PhotoMetadataUpdate): PhotoMetadata {
    if (this.persist) return this.persist.update(photoId, patch);
    const existing = this.metadataById[photoId] ?? {};
    const merged: PhotoMetadata = { ...existing, updatedAt: Date.now() };
    if (patch.caption !== undefined) merged.caption = patch.caption;
    if (patch.notes !== undefined) merged.notes = patch.notes;
    if (patch.tags !== undefined) merged.tags = patch.tags;
    if (patch.rating !== undefined) {
      if (patch.rating === null || patch.rating === 0) delete merged.rating;
      else merged.rating = patch.rating;
    }
    if (patch.dateTakenMs !== undefined) {
      if (patch.dateTakenMs === null) delete merged.dateTakenMs;
      else merged.dateTakenMs = patch.dateTakenMs;
    }
    if (patch.gpsLatitude !== undefined) {
      if (patch.gpsLatitude === null) delete merged.gpsLatitude;
      else merged.gpsLatitude = patch.gpsLatitude;
    }
    if (patch.gpsLongitude !== undefined) {
      if (patch.gpsLongitude === null) delete merged.gpsLongitude;
      else merged.gpsLongitude = patch.gpsLongitude;
    }
    if (patch.gpsCleared !== undefined) {
      if (patch.gpsCleared) merged.gpsCleared = true;
      else delete merged.gpsCleared;
    }
    this.metadataById[photoId] = merged;
    return merged;
  }

  delete(photoId: string): void {
    if (this.persist?.delete) this.persist.delete(photoId);
    else delete this.metadataById[photoId];
  }

  rekey(oldId: string, newId: string): void {
    if (this.persist?.rekey) this.persist.rekey(oldId, newId);
    else if (this.metadataById[oldId]) {
      this.metadataById[newId] = this.metadataById[oldId];
      delete this.metadataById[oldId];
    }
  }

  flush(): void {
    this.persist?.flush?.();
  }

  *iterBackfillCandidates(
    filter: MetadataBackfillFilter,
    batchSize: number,
  ): Iterable<Array<{ photo: PhotoRecord; metadata: PhotoMetadata | null }>> {
    for (const batch of this.catalog.iterPhotoRecords(batchSize)) {
      const metaBatch = this.getBatch(batch.map((p) => p.id));
      const rows = batch.map((photo) => ({
        photo,
        metadata: metaBatch.get(photo.id) ?? null,
      }));
      if (filter === 'missing-date') {
        const filtered = rows.filter(({ metadata }) => shouldPopulateDateTaken(metadata));
        if (filtered.length > 0) yield filtered;
      } else {
        yield rows;
      }
    }
  }

  backfillMissingDateTaken(photos: PhotoRecord[]): number {
    if (this.persist?.backfillMissingDateTaken) {
      return this.persist.backfillMissingDateTaken(photos);
    }
    return 0;
  }

  backfillIncorrectDateTaken(
    photos: PhotoRecord[],
    locationPathById: ReadonlyMap<string, string>,
  ): number {
    if (this.persist?.backfillIncorrectDateTaken) {
      return this.persist.backfillIncorrectDateTaken(photos, locationPathById);
    }
    return 0;
  }
}
