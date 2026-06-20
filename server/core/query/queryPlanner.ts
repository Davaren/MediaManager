import type { PhotoRecord, PhotosQueryOptions, PhotoSummary } from '../../../src/shared/types';
import { effectiveMediaKind } from '../../../src/shared/mediaKind';
import type { PhotoIndex } from '../store';
import type { getMetadataStore } from '../metadata';
import { NSFW_SUGGESTED_TAG } from '../../../src/shared/nsfwFlag';
import { intersectSets, unionSets } from './setOps';
import type { QueryFilterIndex, QuerySearchIndex } from './queryFilterIndex';

type MetadataStore = ReturnType<typeof getMetadataStore>;

export interface PlannerBuildDeps {
  index: PhotoIndex;
  metadataStore: MetadataStore;
  activeLocationIds: Set<string>;
  hideLivePhotoCompanions: boolean;
  searchIndex: QuerySearchIndex;
  filterIndex: QueryFilterIndex;
}

function locationSeed(
  deps: PlannerBuildDeps,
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

export function collectPlannerSeeds(
  options: PhotosQueryOptions,
  deps: PlannerBuildDeps,
): Set<string>[] {
  const seeds: Set<string>[] = [];
  const { filterIndex, searchIndex } = deps;

  if (options.photoIds?.length) {
    seeds.push(new Set(options.photoIds));
  }

  if (options.mappedPeopleCount !== undefined) {
    seeds.push(filterIndex.getPhotosWithAssignedPeopleCount(options.mappedPeopleCount));
  }

  if (options.personIds?.length) {
    const personMatch = options.personMatch ?? (options.personIds.length > 1 ? 'all' : 'any');
    seeds.push(filterIndex.getPhotosForPersonFilter(options.personIds, personMatch));
  }

  const captionOrTag =
    Boolean(options.captionSearch?.trim()) &&
    Boolean(options.tags?.length) &&
    options.captionTagOr;

  if (captionOrTag) {
    const captionHits = filterIndex.getPhotosForCaptionSearch(options.captionSearch!);
    const tagHits = filterIndex.getPhotosForTags(options.tags!, options.tagMatch ?? 'any');
    seeds.push(unionSets([captionHits, tagHits]));
  } else {
    if (options.tags?.length) {
      seeds.push(filterIndex.getPhotosForTags(options.tags, options.tagMatch ?? 'all'));
    }
    if (options.captionSearch?.trim()) {
      seeds.push(filterIndex.getPhotosForCaptionSearch(options.captionSearch));
    }
  }

  if (options.minRating !== undefined || options.maxRating !== undefined) {
    seeds.push(filterIndex.getPhotosInRatingRange(options.minRating, options.maxRating));
  }

  if (options.nsfwOnly) {
    seeds.push(filterIndex.getPhotosForTags([NSFW_SUGGESTED_TAG]));
  }

  if (options.hasFaces) {
    seeds.push(filterIndex.getPhotosWithFaces());
  }

  if (options.dateFromMs !== undefined || options.dateToMs !== undefined) {
    seeds.push(filterIndex.getPhotosInDateRange(options.dateFromMs, options.dateToMs));
  }

  if (options.hasGeo !== undefined) {
    seeds.push(filterIndex.getPhotosWithGeo(options.hasGeo));
  }

  if (options.placeIds?.length) {
    seeds.push(filterIndex.getPhotosByPlaceIds(options.placeIds));
  }

  if (options.placeSearch?.trim()) {
    seeds.push(filterIndex.getPhotosMatchingPlaceSearch(options.placeSearch));
  }

  if (options.geoBounds) {
    seeds.push(filterIndex.getPhotosInGeoBounds(options.geoBounds));
  }

  const loc = locationSeed(deps, options);
  if (loc) seeds.push(loc);

  if (options.search?.trim()) {
    const scope = loc ?? locationSeed(deps, { ...options, search: undefined }) ?? new Set<string>();
    seeds.push(searchIndex.search(scope, options.search));
  }

  return seeds;
}

function applyPersonExclusion(
  candidates: Set<string>,
  options: PhotosQueryOptions,
  filterIndex: PlannerBuildDeps['filterIndex'],
): Set<string> {
  if (!options.excludePersonIds?.length) return candidates;
  const excluded = filterIndex.getPhotosForPersonFilter(options.excludePersonIds, 'any');
  for (const id of excluded) candidates.delete(id);
  return candidates;
}

export function resolveCandidateIds(
  options: PhotosQueryOptions,
  deps: PlannerBuildDeps,
): Set<string> {
  if (options.photoIds?.length) {
    const ids = new Set<string>();
    for (const id of options.photoIds) {
      const record = deps.index.get(id);
      if (record && deps.activeLocationIds.has(record.locationId)) ids.add(id);
    }
    return applyPersonExclusion(ids, options, deps.filterIndex);
  }

  const seeds = collectPlannerSeeds(options, deps);
  if (seeds.length === 0) {
    return applyPersonExclusion(
      locationSeed(deps, options) ?? new Set<string>(),
      options,
      deps.filterIndex,
    );
  }

  const sorted = [...seeds].sort((a, b) => a.size - b.size);
  return applyPersonExclusion(intersectSets(sorted), options, deps.filterIndex);
}

export function passesRecordFilters(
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

export function nsfwTaggedPhotoIds(deps: PlannerBuildDeps): Set<string> {
  return deps.filterIndex.getPhotosForTags([NSFW_SUGGESTED_TAG]);
}

export function materializeCandidates(
  candidateIds: Set<string>,
  options: PhotosQueryOptions,
  deps: PlannerBuildDeps,
): PhotoRecord[] {
  const hideCompanions = deps.hideLivePhotoCompanions;
  const nsfwTagged =
    options.hideNsfw || options.nsfwOnly ? nsfwTaggedPhotoIds(deps) : null;
  const records: PhotoRecord[] = [];
  for (const id of candidateIds) {
    const record = deps.index.get(id);
    if (!record) continue;
    if (!deps.activeLocationIds.has(record.locationId)) continue;
    if (!passesRecordFilters(record, options, hideCompanions)) continue;
    if (options.nsfwOnly && nsfwTagged && !nsfwTagged.has(id)) continue;
    if (options.hideNsfw && nsfwTagged?.has(id)) continue;
    records.push(record);
  }
  return records;
}
