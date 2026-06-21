import type {
  FindSimilarOptions,
  PhotosBootstrapResult,
  PhotosIndicesResult,
  PhotosQueryOptions,
  PhotosQueryResult,
  PhotosSnapshotResult,
} from '../../../src/shared/types';
import { LIBRARY_PAGE_SIZE } from '../../../src/shared/photoPagination';
import { sectionsForWindow } from '../../../src/shared/sectionLayout';
import { listEditedPhotoIds } from '../edits';
import { FilterIndex } from '../filterIndex';
import { findSimilarPhotos } from '../duplicates';
import { invalidateQuerySnapshots } from '../querySnapshot';
import { rebuildSearchIndex, reindexPhotoInSearch } from '../querySnapshotSearch';
import { rebuildFilterIndexForDeps, reindexPhotoInFilter } from '../querySnapshotFilter';
import { useSqliteQueryIndex } from '../library/storePlan';
import { initLibraryStore } from '../library/init';
import {
  SqliteFilterIndex,
  SqliteSearchIndex,
  syncPhotoCatalogRow,
} from '../library/queryIndex';
import { collectSearchFieldsForRecord } from '../searchFields';
import { InMemoryPhotoQueryRepository } from '../repositories/memory/inMemoryPhotoQueryRepository';
import { queryPhotoFlatIndices } from '../query/sqlQueryPlanner';
import { buildQuerySnapshot } from '../querySnapshot';
import { useSqliteCatalog } from '../library/storePlan';
import type { MediaManagerDeps } from './deps';
import { PhotoSearchIndex } from '../../../src/shared/searchIndex';

type AnyFilterIndex = FilterIndex | SqliteFilterIndex;
type AnySearchIndex = PhotoSearchIndex | SqliteSearchIndex;

export class QueryService {
  private searchIndex: AnySearchIndex | null = null;
  private searchIndexBuiltForRevision = -1;
  private filterIndex: AnyFilterIndex | null = null;
  private filterIndexBuiltForRevision = -1;

  private static readonly MAX_INCREMENTAL_CHANGES = 2000;

  constructor(private deps: MediaManagerDeps) {}

  private useSqliteIndex(): boolean {
    return useSqliteQueryIndex();
  }

  private getActiveLocationIds(): Set<string> {
    return new Set(this.deps.settings.get().locations.map((l) => l.id));
  }

  private hideLivePhotoCompanions(): boolean {
    return this.deps.settings.get().hideLivePhotoCompanions ?? true;
  }

  private ensureSearchIndex(): AnySearchIndex {
    const revision = this.deps.index.getRevision();
    if (this.useSqliteIndex()) {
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

    if (!this.searchIndex) {
      this.searchIndex = rebuildSearchIndex(
        this.deps.index,
        this.deps.metadataStore,
        this.getActiveLocationIds(),
      );
      this.searchIndexBuiltForRevision = revision;
      invalidateQuerySnapshots();
      return this.searchIndex;
    }
    if (this.searchIndexBuiltForRevision !== revision) {
      const pending = this.deps.index.getChangesSince(this.searchIndexBuiltForRevision);
      if (pending.length > QueryService.MAX_INCREMENTAL_CHANGES) {
        this.searchIndex = rebuildSearchIndex(
          this.deps.index,
          this.deps.metadataStore,
          this.getActiveLocationIds(),
        );
      } else {
        for (const entry of pending) {
          if (entry.type === 'remove') {
            this.searchIndex!.removePhoto(entry.id);
          } else {
            const record = this.deps.index.get(entry.id);
            if (record) {
              reindexPhotoInSearch(this.searchIndex as PhotoSearchIndex, record, this.deps.metadataStore);
            }
          }
        }
      }
      this.searchIndexBuiltForRevision = revision;
      invalidateQuerySnapshots();
    }
    return this.searchIndex;
  }

  private ensureFilterIndex(): AnyFilterIndex {
    const revision = this.deps.index.getRevision();
    if (this.useSqliteIndex()) {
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

    if (!this.filterIndex) {
      this.filterIndex = rebuildFilterIndexForDeps(
        this.deps.index,
        this.deps.metadataStore,
        this.getActiveLocationIds(),
        this.hideLivePhotoCompanions(),
      );
      this.filterIndexBuiltForRevision = revision;
      invalidateQuerySnapshots();
      return this.filterIndex;
    }
    if (this.filterIndexBuiltForRevision !== revision) {
      const pending = this.deps.index.getChangesSince(this.filterIndexBuiltForRevision);
      if (pending.length > QueryService.MAX_INCREMENTAL_CHANGES) {
        this.filterIndex = rebuildFilterIndexForDeps(
          this.deps.index,
          this.deps.metadataStore,
          this.getActiveLocationIds(),
          this.hideLivePhotoCompanions(),
        );
      } else {
        const hide = this.hideLivePhotoCompanions();
        for (const entry of pending) {
          if (entry.type === 'remove') {
            this.filterIndex!.removePhoto(entry.id);
          } else {
            const record = this.deps.index.get(entry.id);
            reindexPhotoInFilter(this.filterIndex as FilterIndex, record, this.deps.metadataStore, hide);
          }
        }
      }
      this.filterIndexBuiltForRevision = revision;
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
    if (this.useSqliteIndex()) {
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
      return;
    }
    if (!record) {
      searchIndex.removePhoto(photoId);
      filterIndex.removePhoto(photoId);
    } else {
      reindexPhotoInSearch(searchIndex as PhotoSearchIndex, record, this.deps.metadataStore);
      reindexPhotoInFilter(
        filterIndex as FilterIndex,
        record,
        this.deps.metadataStore,
        this.hideLivePhotoCompanions(),
      );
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

  queryPhotosCount(options: PhotosQueryOptions): number {
    return this.deps.repositories.photoQuery.queryCount(options);
  }

  queryPhotosSnapshot(options: PhotosQueryOptions): PhotosSnapshotResult {
    return this.deps.repositories.photoQuery.querySnapshot(options);
  }

  iterateQueryPhotoIds(options: PhotosQueryOptions, batchSize = 400): string[] {
    const ids: string[] = [];
    for (const chunk of this.deps.repositories.photoQuery.iterateIds(options, batchSize)) {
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

    const offset = options.offset ?? 0;
    const groupBy = options.groupBy ?? 'none';
    const limit = options.limit ?? 400;

    const { ids: windowIds, total } = photoQuery.queryPage(options, offset, limit);
    const summaries = photoQuery.enrichSummaries(windowIds);

    if (photoQuery instanceof InMemoryPhotoQueryRepository && groupBy !== 'none') {
      const sections = photoQuery.sectionsForWindow(options, offset, limit);
      return {
        sections,
        total,
        hasMore: offset + windowIds.length < total,
        offset,
        sectionBoundaries: this.queryPhotosSnapshot(options).sectionBoundaries,
      };
    }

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
    const snapshot = this.queryPhotosSnapshot(options);
    const pageResult = this.queryPhotos({
      ...options,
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

    if (useSqliteCatalog()) {
      return {
        indices: queryPhotoFlatIndices(options, this.getPlannerDeps(), unique),
      };
    }

    const snapshot = buildQuerySnapshot(options, this.getPlannerDeps());
    const sortedIds = snapshot.sortedIds;
    const indices: Record<string, number> = {};
    for (const id of unique) {
      const idx = sortedIds.indexOf(id);
      if (idx >= 0) indices[id] = idx;
    }
    return { indices };
  }
}
