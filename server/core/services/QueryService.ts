import type {
  FindSimilarOptions,
  PhotosBootstrapResult,
  PhotosIndicesResult,
  PhotosQueryOptions,
  PhotosQueryResult,
  PhotosSnapshotResult,
} from '../../../src/shared/types';
import { LIBRARY_PAGE_SIZE } from '../../../src/shared/photoPagination';
import { listEditedPhotoIds } from '../edits';
import { findSimilarPhotos } from '../duplicates';
import { invalidateQuerySnapshots } from '../querySnapshot';
import { initLibraryStore } from '../library/init';
import {
  SqliteFilterIndex,
  SqliteSearchIndex,
  syncPhotoCatalogRow,
} from '../library/queryIndex';
import { applyNsfwPolicyFromSettings } from '../../../src/shared/nsfwQueryPolicy';
import { queryPhotoFlatIndices } from '../query/sqlQueryPlanner';
import { collectSearchFieldsForRecord } from '../searchFields';
import type { MediaManagerDeps } from './deps';

export class QueryService {
  private searchIndex: SqliteSearchIndex | null = null;
  private searchIndexBuiltForRevision = -1;
  private filterIndex: SqliteFilterIndex | null = null;
  private filterIndexBuiltForRevision = -1;

  constructor(private deps: MediaManagerDeps) {}

  private getActiveLocationIds(): Set<string> {
    return new Set(this.deps.settings.get().locations.map((l) => l.id));
  }

  private hideLivePhotoCompanions(): boolean {
    return this.deps.settings.get().hideLivePhotoCompanions ?? true;
  }

  private ensureSearchIndex(): SqliteSearchIndex {
    const revision = this.deps.index.getRevision();
    initLibraryStore();
    if (!this.searchIndex) {
      this.searchIndex = new SqliteSearchIndex();
      this.filterIndex = this.filterIndex ?? new SqliteFilterIndex();
      this.searchIndexBuiltForRevision = revision;
      this.filterIndexBuiltForRevision = revision;
      invalidateQuerySnapshots();
      return this.searchIndex;
    }
    if (this.searchIndexBuiltForRevision !== revision) {
      this.searchIndexBuiltForRevision = revision;
      this.filterIndexBuiltForRevision = revision;
      invalidateQuerySnapshots();
    }
    return this.searchIndex;
  }

  private ensureFilterIndex(): SqliteFilterIndex {
    const revision = this.deps.index.getRevision();
    initLibraryStore();
    if (!this.filterIndex) {
      this.filterIndex = new SqliteFilterIndex();
      this.searchIndex = this.searchIndex ?? new SqliteSearchIndex();
      this.filterIndexBuiltForRevision = revision;
      this.searchIndexBuiltForRevision = revision;
      invalidateQuerySnapshots();
      return this.filterIndex;
    }
    if (this.filterIndexBuiltForRevision !== revision) {
      this.filterIndexBuiltForRevision = revision;
      this.searchIndexBuiltForRevision = revision;
      invalidateQuerySnapshots();
    }
    return this.filterIndex;
  }

  invalidateCaches(): void {
    this.searchIndex = null;
    this.searchIndexBuiltForRevision = -1;
    this.filterIndex = null;
    this.filterIndexBuiltForRevision = -1;
    invalidateQuerySnapshots();
  }

  reindexPhoto(photoId: string): void {
    const record = this.deps.index.get(photoId);
    const searchIndex = this.ensureSearchIndex();
    const filterIndex = this.ensureFilterIndex();
    if (!record) {
      searchIndex.removePhoto(photoId);
      filterIndex.removePhoto(photoId);
    } else {
      syncPhotoCatalogRow(record, this.deps.metadataStore);
      const fields = collectSearchFieldsForRecord(record, this.deps.metadataStore);
      searchIndex.indexPhoto(record.id, fields);
      filterIndex.indexPhoto(record, this.deps.metadataStore);
    }
    invalidateQuerySnapshots();
  }

  getPlannerDeps() {
    return {
      index: this.deps.index,
      metadataStore: this.deps.metadataStore,
      activeLocationIds: this.getActiveLocationIds(),
      hideLivePhotoCompanions: this.hideLivePhotoCompanions(),
      searchIndex: this.ensureSearchIndex(),
      filterIndex: this.ensureFilterIndex(),
    };
  }

  private resolveQueryOptions(options: PhotosQueryOptions): PhotosQueryOptions {
    return applyNsfwPolicyFromSettings(options, this.deps.settings.get());
  }

  queryPhotosCount(options: PhotosQueryOptions): number {
    return this.deps.repositories.photoQuery.queryCount(this.resolveQueryOptions(options));
  }

  queryPhotosSnapshot(options: PhotosQueryOptions): PhotosSnapshotResult {
    return this.deps.repositories.photoQuery.querySnapshot(this.resolveQueryOptions(options));
  }

  iterateQueryPhotoIds(options: PhotosQueryOptions, batchSize = 400): string[] {
    const resolved = this.resolveQueryOptions(options);
    const ids: string[] = [];
    for (const chunk of this.deps.repositories.photoQuery.iterateIds(resolved, batchSize)) {
      ids.push(...chunk);
    }
    return ids;
  }

  queryPhotos(options: PhotosQueryOptions): PhotosQueryResult {
    const { index } = this.deps;
    const { photoQuery } = this.deps.repositories;
    const edited = listEditedPhotoIds();
    index.setHasEditsFn((id) => edited.has(id));
    index.setGetMetadataFn((id) => this.deps.repositories.metadata.getForSummary(id));

    const resolved = this.resolveQueryOptions(options);
    const offset = resolved.offset ?? 0;
    const groupBy = resolved.groupBy ?? 'none';
    const limit = resolved.limit ?? 400;

    const { ids: windowIds, total } = photoQuery.queryPage(resolved, offset, limit);
    const summaries = photoQuery.enrichSummaries(windowIds);

    const photos = windowIds
      .map((id) => summaries.get(id))
      .filter((p): p is NonNullable<typeof p> => p != null);
    const sections =
      photos.length > 0 ? [{ title: groupBy === 'none' ? '' : 'Results', photos }] : [];

    return {
      sections,
      total,
      hasMore: offset + windowIds.length < total,
      offset,
      sectionBoundaries: [],
    };
  }

  async findSimilar(targetPhotoId: string, options?: FindSimilarOptions) {
    const { catalog } = this.deps.repositories;
    const locationIds = options?.locationIds;
    const candidateIds: string[] = [];
    if (locationIds && locationIds.length > 0) {
      for (const locationId of locationIds) {
        catalog.forEachByLocation(locationId, (p) => candidateIds.push(p.id));
      }
    } else {
      for (const batch of catalog.iterPhotoRecords(500)) {
        for (const p of batch) candidateIds.push(p.id);
      }
    }
    return findSimilarPhotos(targetPhotoId, candidateIds, this.deps.index, options);
  }

  queryPhotosBootstrap(options: PhotosQueryOptions): PhotosBootstrapResult {
    const resolved = this.resolveQueryOptions(options);
    const snapshot = this.queryPhotosSnapshot(resolved);
    const pageResult = this.queryPhotos({
      ...resolved,
      offset: 0,
      limit: LIBRARY_PAGE_SIZE,
    });
    const photos = pageResult.sections.flatMap((s) => s.photos);
    return {
      total: snapshot.total,
      sectionBoundaries: snapshot.sectionBoundaries,
      page: {
        offset: 0,
        ids: photos.map((p) => p.id),
        photos,
      },
    };
  }

  queryPhotoIndices(options: PhotosQueryOptions, photoIds: string[]): PhotosIndicesResult {
    const unique = [...new Set(photoIds)];
    if (unique.length === 0) return { indices: {} };
    return {
      indices: queryPhotoFlatIndices(this.resolveQueryOptions(options), this.getPlannerDeps(), unique),
    };
  }
}
