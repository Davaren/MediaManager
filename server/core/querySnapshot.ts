import { LruCache } from './lruCache';
import type { GroupBy, PhotoRecord, PhotosQueryOptions, PhotoSummary, SectionBoundary } from '../../src/shared/types';
import { photosFilterKey } from '../../src/shared/filterKey';
import { PhotoSearchIndex } from '../../src/shared/searchIndex';
import { computeSectionBoundariesFromRecords } from '../../src/shared/sectionLayout';
import { enrichSummary } from './ai/queryFilter';
import { getPhotoGeoSummary } from './geo/geoStore';
import { listEditedPhotoIds } from './edits';
import type { FilterIndex } from './filterIndex';
import type { SqliteFilterIndex, SqliteSearchIndex } from './library/queryIndex';
import { toSummary } from './photosQuery';
import type { PhotoIndex } from './store';
import type { getMetadataStore } from './metadata';
import { recordSortDateMs } from '../../src/shared/recordSortDate';
import { useSqliteCatalog, useSqliteQueryIndex } from './library/storePlan';
import type { QueryFilterIndex, QuerySearchIndex } from './query/queryFilterIndex';
import {
  materializeCandidates,
  resolveCandidateIds,
  type PlannerBuildDeps,
} from './query/queryPlanner';

type MetadataStore = ReturnType<typeof getMetadataStore>;

export interface QuerySnapshot {
  filterKey: string;
  sortedIds: string[];
  sectionBoundaries: SectionBoundary[];
  total: number;
  builtAt: number;
  indexRevision: number;
  searchIndexRevision: number;
  filterIndexRevision: number;
}

export interface SnapshotBuildDeps {
  index: PhotoIndex;
  metadataStore: MetadataStore;
  activeLocationIds: Set<string>;
  hideLivePhotoCompanions: boolean;
  searchIndex: QuerySearchIndex;
  filterIndex: QueryFilterIndex;
}

export interface SnapshotBuildOptions {
  countOnly?: boolean;
}

const MAX_SNAPSHOT_CACHE_ENTRIES = 64;
const snapshotCache = new LruCache<string, QuerySnapshot>(MAX_SNAPSHOT_CACHE_ENTRIES);
let cachedIndexRevision = -1;
let cachedSearchRevision = -1;
let cachedFilterRevision = -1;

export function invalidateQuerySnapshots(): void {
  snapshotCache.clear();
}

export function getQuerySnapshotCacheSize(): number {
  return snapshotCache.size;
}

export function invalidateQuerySnapshotsIfStale(
  indexRevision: number,
  searchRevision: number,
  filterRevision: number,
): void {
  if (
    indexRevision !== cachedIndexRevision ||
    searchRevision !== cachedSearchRevision ||
    filterRevision !== cachedFilterRevision
  ) {
    snapshotCache.clear();
    cachedIndexRevision = indexRevision;
    cachedSearchRevision = searchRevision;
    cachedFilterRevision = filterRevision;
  }
}

function sortRecords(
  records: PhotoRecord[],
  options: PhotosQueryOptions,
  metadataStore: MetadataStore,
  filterIndex: QueryFilterIndex,
): PhotoRecord[] {
  const sort = options.sort ?? 'date-desc';
  const sortDate = (record: PhotoRecord) =>
    recordSortDateMs(
      record,
      metadataStore.getForSummary(record.id),
      filterIndex.getDateTakenMs(record.id),
      !useSqliteCatalog() && !useSqliteQueryIndex(),
    );

  if (sort === 'name') {
    return [...records].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true }),
    );
  }

  if (sort === 'rating-desc') {
    const keyed = records.map((record) => ({
      record,
      rating: metadataStore.getForSummary(record.id)?.rating ?? 0,
      dateMs: sortDate(record),
    }));
    keyed.sort((a, b) => {
      if (b.rating !== a.rating) return b.rating - a.rating;
      return b.dateMs - a.dateMs;
    });
    return keyed.map((entry) => entry.record);
  }

  const keyed = records.map((record) => ({ record, dateMs: sortDate(record) }));
  if (sort === 'date-desc') {
    keyed.sort((a, b) => b.dateMs - a.dateMs);
  } else {
    keyed.sort((a, b) => a.dateMs - b.dateMs);
  }
  return keyed.map((entry) => entry.record);
}

function placeSortKey(record: PhotoRecord, groupBy: GroupBy): string {
  const geo = getPhotoGeoSummary(record.id);
  if (groupBy === 'country') return geo?.country ?? 'Unknown place';
  if (groupBy === 'city') return geo?.city ?? geo?.displayName ?? geo?.country ?? 'Unknown place';
  return '';
}

function sortRecordsForGroup(
  records: PhotoRecord[],
  groupBy: GroupBy,
  metadataStore: MetadataStore,
  filterIndex: QueryFilterIndex,
): PhotoRecord[] {
  const base = sortRecords(records, { sort: 'date-desc' }, metadataStore, filterIndex);
  if (groupBy !== 'country' && groupBy !== 'city') return base;
  return [...base].sort((a, b) => {
    const ta = placeSortKey(a, groupBy);
    const tb = placeSortKey(b, groupBy);
    const cmp = ta.localeCompare(tb, undefined, { sensitivity: 'base' });
    if (cmp !== 0) return cmp;
    return b.mtimeMs - a.mtimeMs;
  });
}

function computePlaceSectionBoundaries(
  sorted: PhotoRecord[],
  groupBy: GroupBy,
): SectionBoundary[] {
  if (sorted.length === 0) return [];
  const boundaries: SectionBoundary[] = [];
  let currentTitle = placeSortKey(sorted[0]!, groupBy);
  boundaries.push({ flatOffset: 0, title: currentTitle });
  for (let i = 1; i < sorted.length; i++) {
    const title = placeSortKey(sorted[i]!, groupBy);
    if (title !== currentTitle) {
      currentTitle = title;
      boundaries.push({ flatOffset: i, title });
    }
  }
  return boundaries;
}

export function buildQuerySnapshot(
  options: PhotosQueryOptions,
  deps: SnapshotBuildDeps,
  buildOptions: SnapshotBuildOptions = {},
): QuerySnapshot {
  const filterKey = photosFilterKey(options);
  const indexRevision = deps.index.getRevision();
  invalidateQuerySnapshotsIfStale(
    indexRevision,
    deps.searchIndex.revision,
    deps.filterIndex.revision,
  );

  const cached = snapshotCache.get(filterKey);
  if (cached) {
    if (buildOptions.countOnly) {
      return {
        ...cached,
        sortedIds: [],
        sectionBoundaries: [],
        builtAt: Date.now(),
      };
    }
    return cached;
  }

  const plannerDeps: PlannerBuildDeps = deps;
  const candidateIds = resolveCandidateIds(options, plannerDeps);
  const candidates = materializeCandidates(candidateIds, options, plannerDeps);

  if (buildOptions.countOnly) {
    return {
      filterKey,
      sortedIds: [],
      sectionBoundaries: [],
      total: candidates.length,
      builtAt: Date.now(),
      indexRevision,
      searchIndexRevision: deps.searchIndex.revision,
      filterIndexRevision: deps.filterIndex.revision,
    };
  }

  const sorted =
    options.groupBy === 'country' || options.groupBy === 'city'
      ? sortRecordsForGroup(candidates, options.groupBy, deps.metadataStore, deps.filterIndex)
      : sortRecords(candidates, options, deps.metadataStore, deps.filterIndex);
  const sortedIds = sorted.map((r) => r.id);

  const groupBy = options.groupBy ?? 'none';
  let sectionBoundaries: SectionBoundary[] = [];
  if (groupBy !== 'none' && sorted.length > 0) {
    if (groupBy === 'country' || groupBy === 'city') {
      sectionBoundaries = computePlaceSectionBoundaries(sorted, groupBy);
    } else {
      sectionBoundaries = computeSectionBoundariesFromRecords(
        sorted,
        (record) => deps.metadataStore.getForSummary(record.id),
        groupBy,
      );
    }
  }

  const snapshot: QuerySnapshot = {
    filterKey,
    sortedIds,
    sectionBoundaries,
    total: sortedIds.length,
    builtAt: Date.now(),
    indexRevision,
    searchIndexRevision: deps.searchIndex.revision,
    filterIndexRevision: deps.filterIndex.revision,
  };
  snapshotCache.set(filterKey, snapshot);
  return snapshot;
}

export function enrichWindowSummaries(
  ids: string[],
  index: PhotoIndex,
  metadataStore: MetadataStore,
): Map<string, PhotoSummary> {
  const edited = listEditedPhotoIds();
  index.setHasEditsFn((id) => edited.has(id));
  index.setGetMetadataFn((id) => metadataStore.getForSummary(id));
  const map = new Map<string, PhotoSummary>();
  for (const id of ids) {
    const record = index.get(id);
    if (!record) continue;
    const metadata = metadataStore.getForSummary(id);
    const summary = enrichSummary(
      toSummary(record, {
        hasEdits: edited.has(id),
        metadata,
      }),
    );
    const geo = getPhotoGeoSummary(id);
    map.set(id, geo ? { ...summary, geo } : summary);
  }
  return map;
}

export {
  rebuildSearchIndex,
  reindexPhotoInSearch,
} from './querySnapshotSearch';

export type { FilterIndex, SqliteFilterIndex, SqliteSearchIndex };
