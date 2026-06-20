import type {
  FindSimilarOptions,
  PhotosQueryOptions,
  PhotosQueryResult,
  PhotosSnapshotResult,
} from '../../../src/shared/types';
import { sectionsForWindow } from '../../../src/shared/sectionLayout';
import { PhotoSearchIndex } from '../../../src/shared/searchIndex';
import { listEditedPhotoIds } from '../edits';
import { FilterIndex } from '../filterIndex';
import { findSimilarPhotos } from '../duplicates';
import {
  buildQuerySnapshot,
  enrichWindowSummaries,
  invalidateQuerySnapshots,
} from '../querySnapshot';
import { rebuildSearchIndex, reindexPhotoInSearch } from '../querySnapshotSearch';
import { rebuildFilterIndexForDeps, reindexPhotoInFilter } from '../querySnapshotFilter';
import { useSqliteQueryIndex } from '../library/storePlan';
import { initLibraryStore } from '../library/init';
import { getLibraryDb } from '../library/libraryDb';
import {
  SqliteFilterIndex,
  SqliteSearchIndex,
  syncPhotoCatalogRow,
} from '../library/queryIndex';
import { collectSearchFieldsForRecord } from '../searchFields';
import {
  applyLibraryIndexChanges,
  syncLibraryCatalogFromIndex,
} from '../library/catalogSync';
import type { MediaManagerDeps } from './deps';

type AnyFilterIndex = FilterIndex | SqliteFilterIndex;
type AnySearchIndex = PhotoSearchIndex | SqliteSearchIndex;

export class QueryService {
  private searchIndex: AnySearchIndex | null = null;
  private searchIndexBuiltForRevision = -1;
  private filterIndex: AnyFilterIndex | null = null;
  private filterIndexBuiltForRevision = -1;
  private libraryCatalogSynced = false;

  /** Rebuild when incremental catch-up would process more than this many changes. */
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

  private ensureLibraryReady(): void {
    if (!this.useSqliteIndex()) return;
    initLibraryStore();
    if (!this.libraryCatalogSynced) {
      const row = getLibraryDb()
        .prepare('SELECT COUNT(*) AS c FROM photos')
        .get() as { c: number } | undefined;
      if (row && Number(row.c) > 0) {
        this.libraryCatalogSynced = true;
        return;
      }
      syncLibraryCatalogFromIndex(this.deps, this.getActiveLocationIds());
      this.libraryCatalogSynced = true;
    }
  }

  private applySearchIndexChanges(sinceRevision: number): void {
    if (!this.searchIndex) return;
    if (this.useSqliteIndex()) {
      applyLibraryIndexChanges(
        this.deps,
        sinceRevision,
        this.filterIndex as SqliteFilterIndex,
        this.searchIndex as SqliteSearchIndex,
        this.hideLivePhotoCompanions(),
      );
      return;
    }
    const { index, metadataStore } = this.deps;
    for (const entry of index.getChangesSince(sinceRevision)) {
      if (entry.type === 'remove') {
        this.searchIndex.removePhoto(entry.id);
      } else {
        const record = index.get(entry.id);
        if (record) reindexPhotoInSearch(this.searchIndex as PhotoSearchIndex, record, metadataStore);
      }
    }
  }

  private applyFilterIndexChanges(sinceRevision: number): void {
    if (!this.filterIndex) return;
    if (this.useSqliteIndex()) return;
    const { index, metadataStore } = this.deps;
    const hide = this.hideLivePhotoCompanions();
    for (const entry of index.getChangesSince(sinceRevision)) {
      if (entry.type === 'remove') {
        this.filterIndex.removePhoto(entry.id);
      } else {
        const record = index.get(entry.id);
        reindexPhotoInFilter(this.filterIndex as FilterIndex, record, metadataStore, hide);
      }
    }
  }

  private ensureSearchIndex(): AnySearchIndex {
    const revision = this.deps.index.getRevision();
    if (this.useSqliteIndex()) {
      this.ensureLibraryReady();
      if (!this.searchIndex) {
        this.searchIndex = new SqliteSearchIndex();
        this.filterIndex = this.filterIndex ?? new SqliteFilterIndex();
        this.searchIndexBuiltForRevision = revision;
        this.filterIndexBuiltForRevision = revision;
        invalidateQuerySnapshots();
        return this.searchIndex;
      }
      if (this.searchIndexBuiltForRevision !== revision) {
        applyLibraryIndexChanges(
          this.deps,
          this.searchIndexBuiltForRevision,
          this.filterIndex as SqliteFilterIndex,
          this.searchIndex as SqliteSearchIndex,
          this.hideLivePhotoCompanions(),
        );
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
        this.applySearchIndexChanges(this.searchIndexBuiltForRevision);
      }
      this.searchIndexBuiltForRevision = revision;
      invalidateQuerySnapshots();
    }
    return this.searchIndex;
  }

  private ensureFilterIndex(): AnyFilterIndex {
    const revision = this.deps.index.getRevision();
    if (this.useSqliteIndex()) {
      this.ensureLibraryReady();
      if (!this.filterIndex) {
        this.filterIndex = new SqliteFilterIndex();
        this.searchIndex = this.searchIndex ?? new SqliteSearchIndex();
        this.filterIndexBuiltForRevision = revision;
        this.searchIndexBuiltForRevision = revision;
        invalidateQuerySnapshots();
        return this.filterIndex;
      }
      if (this.filterIndexBuiltForRevision !== revision) {
        applyLibraryIndexChanges(
          this.deps,
          this.filterIndexBuiltForRevision,
          this.filterIndex as SqliteFilterIndex,
          this.searchIndex as SqliteSearchIndex,
          this.hideLivePhotoCompanions(),
        );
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
        this.applyFilterIndexChanges(this.filterIndexBuiltForRevision);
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
    this.libraryCatalogSynced = false;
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

  private snapshotDeps() {
    return {
      index: this.deps.index,
      metadataStore: this.deps.metadataStore,
      activeLocationIds: this.getActiveLocationIds(),
      hideLivePhotoCompanions: this.hideLivePhotoCompanions(),
      searchIndex: this.ensureSearchIndex(),
      filterIndex: this.ensureFilterIndex(),
    };
  }

  getPlannerDeps() {
    return this.snapshotDeps();
  }

  queryPhotosCount(options: PhotosQueryOptions): number {
    const snapshot = buildQuerySnapshot(options, this.snapshotDeps(), { countOnly: true });
    return snapshot.total;
  }

  queryPhotosSnapshot(options: PhotosQueryOptions): PhotosSnapshotResult {
    const snapshot = buildQuerySnapshot(options, this.snapshotDeps());
    return {
      total: snapshot.total,
      sectionBoundaries: snapshot.sectionBoundaries,
      sortedIds: snapshot.sortedIds,
    };
  }

  queryPhotos(options: PhotosQueryOptions): PhotosQueryResult {
    const { index, metadataStore } = this.deps;

    const edited = listEditedPhotoIds();
    index.setHasEditsFn((id) => edited.has(id));
    index.setGetMetadataFn((id) => metadataStore.getForSummary(id));

    const snapshot = buildQuerySnapshot(options, this.snapshotDeps());

    const offset = options.offset ?? 0;
    const limit = options.limit ?? snapshot.total;
    const windowIds = snapshot.sortedIds.slice(offset, offset + limit);
    const summaries = enrichWindowSummaries(windowIds, index, metadataStore);
    const groupBy = options.groupBy ?? 'none';
    const sections = sectionsForWindow(
      snapshot.sortedIds,
      summaries,
      snapshot.sectionBoundaries,
      offset,
      limit,
      groupBy,
    );

    return {
      sections,
      total: snapshot.total,
      hasMore: offset + windowIds.length < snapshot.total,
      offset,
      sectionBoundaries: snapshot.sectionBoundaries,
    };
  }

  async findSimilar(targetPhotoId: string, options?: FindSimilarOptions) {
    const { index } = this.deps;
    const locationIds = options?.locationIds;
    const candidateIds: string[] = [];
    if (locationIds && locationIds.length > 0) {
      for (const locationId of locationIds) {
        index.forEachByLocation(locationId, (p) => candidateIds.push(p.id));
      }
    } else {
      candidateIds.push(...index.all().map((p) => p.id));
    }
    return findSimilarPhotos(targetPhotoId, candidateIds, index, options);
  }
}
