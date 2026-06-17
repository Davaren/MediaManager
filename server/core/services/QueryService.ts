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
import type { MediaManagerDeps } from './deps';

export class QueryService {
  private searchIndex: PhotoSearchIndex | null = null;
  private searchIndexBuiltForRevision = -1;
  private filterIndex: FilterIndex | null = null;
  private filterIndexBuiltForRevision = -1;

  /** Rebuild when incremental catch-up would process more than this many changes. */
  private static readonly MAX_INCREMENTAL_CHANGES = 2000;

  constructor(private deps: MediaManagerDeps) {}

  private getActiveLocationIds(): Set<string> {
    return new Set(this.deps.settings.get().locations.map((l) => l.id));
  }

  private hideLivePhotoCompanions(): boolean {
    return this.deps.settings.get().hideLivePhotoCompanions ?? true;
  }

  private applySearchIndexChanges(sinceRevision: number): void {
    if (!this.searchIndex) return;
    const { index, metadataStore } = this.deps;
    for (const entry of index.getChangesSince(sinceRevision)) {
      if (entry.type === 'remove') {
        this.searchIndex.removePhoto(entry.id);
      } else {
        const record = index.get(entry.id);
        if (record) reindexPhotoInSearch(this.searchIndex, record, metadataStore);
      }
    }
  }

  private applyFilterIndexChanges(sinceRevision: number): void {
    if (!this.filterIndex) return;
    const { index, metadataStore } = this.deps;
    const hide = this.hideLivePhotoCompanions();
    for (const entry of index.getChangesSince(sinceRevision)) {
      if (entry.type === 'remove') {
        this.filterIndex.removePhoto(entry.id);
      } else {
        const record = index.get(entry.id);
        reindexPhotoInFilter(this.filterIndex, record, metadataStore, hide);
      }
    }
  }

  private ensureSearchIndex(): PhotoSearchIndex {
    const revision = this.deps.index.getRevision();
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

  private ensureFilterIndex(): FilterIndex {
    const revision = this.deps.index.getRevision();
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
      reindexPhotoInSearch(searchIndex, record, this.deps.metadataStore);
      reindexPhotoInFilter(filterIndex, record, this.deps.metadataStore, this.hideLivePhotoCompanions());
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
