import type { PhotoRecord, PhotosQueryOptions, PhotoSummary, SectionBoundary } from '../../src/shared/types';
import { photosFilterKey } from '../../src/shared/filterKey';
import { PhotoSearchIndex } from '../../src/shared/searchIndex';
import { computeSectionBoundaries } from '../../src/shared/sectionLayout';
import { effectiveMediaKind } from '../../src/shared/mediaKind';
import { enrichSummary } from './ai/queryFilter';
import { listEditedPhotoIds } from './edits';
import { intersectSets, type FilterIndex } from './filterIndex';
import { toSummary } from './photosQuery';
import type { PhotoIndex } from './store';
import type { getMetadataStore } from './metadata';
import { resolveDateTakenMs } from '../../src/shared/photoDate';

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
  searchIndex: PhotoSearchIndex;
  filterIndex: FilterIndex;
}

export interface SnapshotBuildOptions {
  countOnly?: boolean;
}

const snapshotCache = new Map<string, QuerySnapshot>();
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

function passesRecordFilters(
  record: PhotoRecord,
  options: PhotosQueryOptions,
  hideCompanions: boolean,
): boolean {
  if (hideCompanions && record.livePhotoRole === 'companion') return false;
  if (options.locationIds?.length) {
    if (!options.locationIds.includes(record.locationId)) return false;
  }
  if (options.kind && options.kind !== 'all') {
    const summary = { kind: record.kind, ext: record.ext } as PhotoSummary;
    if (effectiveMediaKind(summary) !== options.kind) return false;
  }
  if (options.backupSource && options.backupSource !== 'all') {
    if (record.backupRef?.source !== options.backupSource) return false;
  }
  return true;
}

function sortRecords(
  records: PhotoRecord[],
  options: PhotosQueryOptions,
  metadataStore: MetadataStore,
  filterIndex: FilterIndex,
): PhotoRecord[] {
  const sort = options.sort ?? 'date-desc';
  const sorted = [...records];
  const sortDate = (record: PhotoRecord) => {
    const fromIndex = filterIndex.getDateTakenMs(record.id);
    if (fromIndex !== undefined) return fromIndex;
    const metadata = metadataStore.getForSummary(record.id);
    return resolveDateTakenMs(record, metadata);
  };
  if (sort === 'date-desc') sorted.sort((a, b) => sortDate(b) - sortDate(a));
  else if (sort === 'date-asc') sorted.sort((a, b) => sortDate(a) - sortDate(b));
  else sorted.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return sorted;
}

function minimalSummary(record: PhotoRecord, metadataStore: MetadataStore): PhotoSummary {
  const edited = listEditedPhotoIds();
  const metadata = metadataStore.getForSummary(record.id);
  return toSummary(record, { hasEdits: edited.has(record.id), metadata });
}

function locationSeed(
  deps: SnapshotBuildDeps,
  options: PhotosQueryOptions,
): Set<string> | null {
  const locationIds =
    options.locationIds?.length
      ? options.locationIds.filter((id) => deps.activeLocationIds.has(id))
      : [...deps.activeLocationIds];
  if (locationIds.length === 0) return new Set();
  const ids = new Set<string>();
  for (const locationId of locationIds) {
    deps.index.forEachByLocation(locationId, (record) => {
      if (deps.activeLocationIds.has(record.locationId)) ids.add(record.id);
    });
  }
  return ids;
}

function collectPlannerSeeds(
  options: PhotosQueryOptions,
  deps: SnapshotBuildDeps,
): Set<string>[] {
  const seeds: Set<string>[] = [];
  const { filterIndex, searchIndex } = deps;

  if (options.photoIds?.length) {
    seeds.push(new Set(options.photoIds));
  }

  if (options.personIds?.length) {
    const personMatch = options.personMatch ?? 'any';
    seeds.push(filterIndex.getPhotosForPersonFilter(options.personIds, personMatch));
  }

  if (options.tags?.length) {
    seeds.push(filterIndex.getPhotosForTags(options.tags));
  }

  if (options.hasFaces) {
    seeds.push(filterIndex.getPhotosWithFaces());
  }

  if (options.dateFromMs !== undefined || options.dateToMs !== undefined) {
    seeds.push(filterIndex.getPhotosInDateRange(options.dateFromMs, options.dateToMs));
  }

  const loc = locationSeed(deps, options);
  if (loc) seeds.push(loc);

  if (options.search?.trim()) {
    const scope = loc ?? locationSeed(deps, { ...options, search: undefined }) ?? new Set<string>();
    seeds.push(searchIndex.search(scope, options.search));
  }

  return seeds;
}

function resolveCandidateIds(
  options: PhotosQueryOptions,
  deps: SnapshotBuildDeps,
): Set<string> {
  if (options.photoIds?.length) {
    const ids = new Set<string>();
    for (const id of options.photoIds) {
      const record = deps.index.get(id);
      if (record && deps.activeLocationIds.has(record.locationId)) ids.add(id);
    }
    return ids;
  }

  const seeds = collectPlannerSeeds(options, deps);
  if (seeds.length === 0) {
    const all = locationSeed(deps, options) ?? new Set<string>();
    return all;
  }

  const sorted = [...seeds].sort((a, b) => a.size - b.size);
  return intersectSets(sorted);
}

function materializeCandidates(
  candidateIds: Set<string>,
  options: PhotosQueryOptions,
  deps: SnapshotBuildDeps,
): PhotoRecord[] {
  const hideCompanions = deps.hideLivePhotoCompanions;
  const records: PhotoRecord[] = [];
  for (const id of candidateIds) {
    const record = deps.index.get(id);
    if (!record) continue;
    if (!deps.activeLocationIds.has(record.locationId)) continue;
    if (!passesRecordFilters(record, options, hideCompanions)) continue;
    records.push(record);
  }
  return records;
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

  const candidateIds = resolveCandidateIds(options, deps);
  const candidates = materializeCandidates(candidateIds, options, deps);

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

  const sorted = sortRecords(candidates, options, deps.metadataStore, deps.filterIndex);
  const sortedIds = sorted.map((r) => r.id);

  const groupBy = options.groupBy ?? 'none';
  let sectionBoundaries: SectionBoundary[] = [];
  if (groupBy !== 'none' && sorted.length > 0) {
    const summaries = sorted.map((r) => minimalSummary(r, deps.metadataStore));
    sectionBoundaries = computeSectionBoundaries(summaries, groupBy);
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
    map.set(id, summary);
  }
  return map;
}

export {
  rebuildSearchIndex,
  reindexPhotoInSearch,
} from './querySnapshotSearch';
