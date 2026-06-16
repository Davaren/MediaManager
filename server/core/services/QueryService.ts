import type {
  FindSimilarOptions,
  PhotosQueryOptions,
  PhotosQueryResult,
  PhotosSnapshotResult,
} from '../../../src/shared/types';
import { sectionsForWindow } from '../../../src/shared/sectionLayout';
import { PhotoSearchIndex } from '../../../src/shared/searchIndex';
import { listEditedPhotoIds } from '../edits';
import { findSimilarPhotos } from '../duplicates';
import {
  buildQuerySnapshot,
  enrichWindowSummaries,
  invalidateQuerySnapshots,
  rebuildSearchIndex,
  reindexPhotoInSearch,
} from '../querySnapshot';
import type { MediaManagerDeps } from './deps';

export class QueryService {
  private searchIndex: PhotoSearchIndex | null = null;
  private searchIndexBuiltForRevision = -1;

  /** Rebuild when incremental catch-up would process more than this many changes. */
  private static readonly MAX_INCREMENTAL_CHANGES = 2000;

  constructor(private deps: MediaManagerDeps) {}

  private getActiveLocationIds(): Set<string> {
    return new Set(this.deps.settings.get().locations.map((l) => l.id));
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

  invalidateCaches(): void {
    this.searchIndex = null;
    this.searchIndexBuiltForRevision = -1;
    invalidateQuerySnapshots();
  }

  reindexPhoto(photoId: string): void {
    const record = this.deps.index.get(photoId);
    const searchIndex = this.ensureSearchIndex();
    if (!record) {
      searchIndex.removePhoto(photoId);
    } else {
      reindexPhotoInSearch(searchIndex, record, this.deps.metadataStore);
    }
    invalidateQuerySnapshots();
  }

  queryPhotosSnapshot(options: PhotosQueryOptions): PhotosSnapshotResult {
    const snapshot = buildQuerySnapshot(options, {
      index: this.deps.index,
      metadataStore: this.deps.metadataStore,
      activeLocationIds: this.getActiveLocationIds(),
      hideLivePhotoCompanions: this.deps.settings.get().hideLivePhotoCompanions ?? true,
      searchIndex: this.ensureSearchIndex(),
    });
    return {
      total: snapshot.total,
      sectionBoundaries: snapshot.sectionBoundaries,
      sortedIds: snapshot.sortedIds,
    };
  }

  queryPhotos(options: PhotosQueryOptions): PhotosQueryResult {
    const { index, metadataStore, settings } = this.deps;
    const hideCompanions = settings.get().hideLivePhotoCompanions ?? true;
    const activeLocationIds = this.getActiveLocationIds();
    const searchIndex = this.ensureSearchIndex();

    const edited = listEditedPhotoIds();
    index.setHasEditsFn((id) => edited.has(id));
    index.setGetMetadataFn((id) => metadataStore.getForSummary(id));

    const snapshot = buildQuerySnapshot(options, {
      index,
      metadataStore,
      activeLocationIds,
      hideLivePhotoCompanions: hideCompanions,
      searchIndex,
    });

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
