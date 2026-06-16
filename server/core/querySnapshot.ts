import type { PhotoRecord, PhotosQueryOptions, PhotoSummary, SectionBoundary } from '../../src/shared/types';
import { photosFilterKey } from '../../src/shared/filterKey';
import { PhotoSearchIndex } from '../../src/shared/searchIndex';
import { computeSectionBoundaries } from '../../src/shared/sectionLayout';
import { effectiveMediaKind } from '../../src/shared/mediaKind';
import { resolveDateTakenMs } from '../../src/shared/photoDate';
import { enrichSummary } from './ai/queryFilter';
import { getAnalysisStore } from './ai/analysisStore';
import { getFacesStore } from './ai/facesStore';
import { listEditedPhotoIds } from './edits';
import { collectSearchFieldsForRecord } from './searchFields';
import { toSummary } from './photosQuery';
import type { PhotoIndex } from './store';
import type { getMetadataStore } from './metadata';

type MetadataStore = ReturnType<typeof getMetadataStore>;

export interface QuerySnapshot {
  filterKey: string;
  sortedIds: string[];
  sectionBoundaries: SectionBoundary[];
  total: number;
  builtAt: number;
  indexRevision: number;
  searchIndexRevision: number;
}

export interface SnapshotBuildDeps {
  index: PhotoIndex;
  metadataStore: MetadataStore;
  activeLocationIds: Set<string>;
  hideLivePhotoCompanions: boolean;
  searchIndex: PhotoSearchIndex;
}

const snapshotCache = new Map<string, QuerySnapshot>();
let cachedIndexRevision = -1;
let cachedSearchRevision = -1;

export function invalidateQuerySnapshots(): void {
  snapshotCache.clear();
}

export function getQuerySnapshotCacheSize(): number {
  return snapshotCache.size;
}

export function invalidateQuerySnapshotsIfStale(indexRevision: number, searchRevision: number): void {
  if (indexRevision !== cachedIndexRevision || searchRevision !== cachedSearchRevision) {
    snapshotCache.clear();
    cachedIndexRevision = indexRevision;
    cachedSearchRevision = searchRevision;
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
  if (options.photoIds?.length) {
    if (!options.photoIds.includes(record.id)) return false;
  }
  if (options.backupSource && options.backupSource !== 'all') {
    if (record.backupRef?.source !== options.backupSource) return false;
  }
  return true;
}

function passesAiFilters(
  record: PhotoRecord,
  options: PhotosQueryOptions,
  metadataStore: MetadataStore,
): boolean {
  const analysisStore = getAnalysisStore();
  const facesStore = getFacesStore();

  if (options.hasFaces) {
    if (facesStore.getByPhoto(record.id).length === 0) return false;
  }

  if (options.personIds?.length) {
    const personSet = new Set(options.personIds);
    const faces = facesStore.getByPhoto(record.id);
    if (!faces.some((f) => f.personId && personSet.has(f.personId))) return false;
  }

  if (options.tags?.length) {
    const tagSet = new Set(options.tags.map((t) => t.toLowerCase()));
    const metadata = metadataStore.getForSummary(record.id);
    const metaTags = metadata?.tags?.map((t) => t.toLowerCase()) ?? [];
    const analysis = analysisStore.get(record.id);
    const suggested = analysis?.suggestedTags.map((t) => t.toLowerCase()) ?? [];
    const scene = analysis?.sceneTags.map((t) => t.tag.toLowerCase()) ?? [];
    const all = [...metaTags, ...suggested, ...scene];
    if (![...tagSet].every((t) => all.includes(t))) return false;
  }

  return true;
}

function sortRecords(
  records: PhotoRecord[],
  options: PhotosQueryOptions,
  metadataStore: MetadataStore,
): PhotoRecord[] {
  const sort = options.sort ?? 'date-desc';
  const sorted = [...records];
  const sortDate = (record: PhotoRecord) => {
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

export function buildQuerySnapshot(
  options: PhotosQueryOptions,
  deps: SnapshotBuildDeps,
): QuerySnapshot {
  const filterKey = photosFilterKey(options);
  const indexRevision = deps.index.getRevision();
  invalidateQuerySnapshotsIfStale(indexRevision, deps.searchIndex.revision);

  const cached = snapshotCache.get(filterKey);
  if (cached) return cached;

  const hideCompanions = deps.hideLivePhotoCompanions;
  let candidates: PhotoRecord[] = [];

  if (options.photoIds?.length) {
    for (const id of options.photoIds) {
      const record = deps.index.get(id);
      if (record && deps.activeLocationIds.has(record.locationId)) {
        candidates.push(record);
      }
    }
  } else {
    for (const locationId of deps.activeLocationIds) {
      deps.index.forEachByLocation(locationId, (record) => {
        if (passesRecordFilters(record, options, hideCompanions)) {
          candidates.push(record);
        }
      });
    }
  }

  if (options.search?.trim()) {
    const allowed = deps.searchIndex.search(
      candidates.map((c) => c.id),
      options.search,
    );
    candidates = candidates.filter((c) => allowed.has(c.id));
  }

  candidates = candidates.filter((c) => passesAiFilters(c, options, deps.metadataStore));
  const sorted = sortRecords(candidates, options, deps.metadataStore);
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

export function rebuildSearchIndex(
  index: PhotoIndex,
  metadataStore: MetadataStore,
  activeLocationIds: Set<string>,
): PhotoSearchIndex {
  const searchIndex = new PhotoSearchIndex();
  for (const locationId of activeLocationIds) {
    index.forEachByLocation(locationId, (record) => {
      if (record.livePhotoRole === 'companion') return;
      const fields = collectSearchFieldsForRecord(record, metadataStore);
      searchIndex.indexPhoto(record.id, fields);
    });
  }
  return searchIndex;
}

export function reindexPhotoInSearch(
  searchIndex: PhotoSearchIndex,
  record: PhotoRecord,
  metadataStore: MetadataStore,
): void {
  if (record.livePhotoRole === 'companion') {
    searchIndex.removePhoto(record.id);
    return;
  }
  const fields = collectSearchFieldsForRecord(record, metadataStore);
  searchIndex.indexPhoto(record.id, fields);
}
