import { parseAgentDateRangeArgs } from './dateRangeQuery';
import {
  parseBackupSource,
  parseGroupBy,
  parseKindFilter,
  resolvePersonNames,
} from './librarySearch';
import type { ManagedLocation, PersonWithStats, PhotosQueryOptions, SortMode } from './types';

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

function validLocationIds(
  args: Record<string, unknown>,
  locations: ManagedLocation[],
  scopeLocationIds?: string[],
  skipScope = false,
): string[] | undefined {
  const fromArgs = stringArray(args.locationIds);
  if (fromArgs.length > 0) {
    const known = new Set(locations.map((l) => l.id));
    const valid = fromArgs.filter((id) => known.has(id));
    return valid.length > 0 ? valid : undefined;
  }
  if (skipScope) return undefined;
  return scopeLocationIds?.length ? scopeLocationIds : undefined;
}

function parsePersonMatch(value: unknown): 'any' | 'all' | undefined {
  if (value === 'all' || value === 'any') return value;
  return undefined;
}

function parseSort(value: unknown): SortMode | undefined {
  if (
    value === 'date-desc' ||
    value === 'date-asc' ||
    value === 'name' ||
    value === 'rating-desc'
  ) {
    return value;
  }
  return undefined;
}

function parseTagMatch(value: unknown): 'any' | 'all' | undefined {
  if (value === 'any' || value === 'all') return value;
  return undefined;
}

export function buildSearchOptionsFromToolArgs(
  args: Record<string, unknown>,
  people: PersonWithStats[],
  scopeLocationIds?: string[],
  locations: ManagedLocation[] = [],
): PhotosQueryOptions | { error: string } {
  const options: PhotosQueryOptions = { limit: 50 };

  if (typeof args.search === 'string' && args.search.trim()) {
    options.search = args.search.trim();
  }
  if (typeof args.captionSearch === 'string' && args.captionSearch.trim()) {
    options.captionSearch = args.captionSearch.trim();
  }
  if (args.captionTagOr === true) options.captionTagOr = true;

  if (typeof args.mappedPeopleCount === 'number') {
    options.mappedPeopleCount = Math.floor(args.mappedPeopleCount);
  }
  if (typeof args.minRating === 'number') {
    options.minRating = Math.min(5, Math.max(1, Math.floor(args.minRating)));
  }
  if (typeof args.maxRating === 'number') {
    options.maxRating = Math.min(5, Math.max(1, Math.floor(args.maxRating)));
  }

  const tagMatch = parseTagMatch(args.tagMatch);
  if (tagMatch) options.tagMatch = tagMatch;

  const personNames = Array.isArray(args.personNames)
    ? args.personNames.filter((n): n is string => typeof n === 'string')
    : [];
  const resolution = resolvePersonNames(personNames, people);
  const fromIds = stringArray(args.personIds);
  const personIds = [...new Set([...fromIds, ...resolution.ids])];
  if (personIds.length > 0) options.personIds = personIds;

  const fromExcludeIds = stringArray(args.excludePersonIds);
  const excludeResolution = resolvePersonNames(
    Array.isArray(args.excludePersonNames)
      ? args.excludePersonNames.filter((n): n is string => typeof n === 'string')
      : [],
    people,
  );
  const excludePersonIds = [
    ...new Set([...fromExcludeIds, ...excludeResolution.ids]),
  ];
  if (excludePersonIds.length > 0) options.excludePersonIds = excludePersonIds;

  const personMatch = parsePersonMatch(args.personMatch);
  if (personMatch) options.personMatch = personMatch;
  else if (personIds.length > 1) options.personMatch = 'all';

  if (Array.isArray(args.tags)) {
    options.tags = args.tags
      .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      .map((t) => t.trim());
    const nsfwTagIndex = options.tags.findIndex((t) => t.toLowerCase() === 'nsfw');
    if (nsfwTagIndex >= 0) {
      options.tags.splice(nsfwTagIndex, 1);
      options.nsfwOnly = true;
    }
    if (options.tags.length === 0) delete options.tags;
  }

  const kind = parseKindFilter(args.kind);
  if (kind) options.kind = kind;

  if (args.hasFaces === true) options.hasFaces = true;
  if (args.nsfwOnly === true) options.nsfwOnly = true;
  if (args.hideNsfw === true) options.hideNsfw = true;

  if (typeof args.dateFromMs === 'number') options.dateFromMs = args.dateFromMs;
  if (typeof args.dateToMs === 'number') options.dateToMs = args.dateToMs;

  const dateResult = parseAgentDateRangeArgs(args);
  if ('error' in dateResult) {
    const hasDateArg =
      args.date !== undefined ||
      args.dateFrom !== undefined ||
      args.dateTo !== undefined ||
      args.year !== undefined ||
      args.month !== undefined ||
      args.relativeDate !== undefined;
    if (hasDateArg) return dateResult;
  } else if (dateResult.dateFromMs !== undefined || dateResult.dateToMs !== undefined) {
    options.dateFromMs = dateResult.dateFromMs;
    options.dateToMs = dateResult.dateToMs;
    if (!options.sort) options.sort = 'date-desc';
  } else if (args.clearDate === true) {
    delete options.dateFromMs;
    delete options.dateToMs;
  }

  const sort = parseSort(args.sort);
  if (sort) options.sort = sort;

  if (typeof args.limit === 'number' && args.limit > 0) {
    options.limit = Math.min(200, Math.floor(args.limit));
  }

  if (typeof args.offset === 'number' && args.offset >= 0) {
    options.offset = Math.floor(args.offset);
  }

  const groupBy = parseGroupBy(args.groupBy);
  if (groupBy) options.groupBy = groupBy;

  const backupSource = parseBackupSource(args.backupSource);
  if (backupSource) options.backupSource = backupSource;

  const skipLocationScope = personIds.length > 0 || (options.excludePersonIds?.length ?? 0) > 0;
  const locationIds = validLocationIds(args, locations, scopeLocationIds, skipLocationScope);
  if (locationIds?.length) options.locationIds = locationIds;

  const placeIds = stringArray(args.placeIds);
  if (placeIds?.length) options.placeIds = placeIds;
  if (typeof args.placeSearch === 'string' && args.placeSearch.trim()) {
    options.placeSearch = args.placeSearch.trim();
  }
  if (args.hasGeo === true) options.hasGeo = true;
  if (args.hasGeo === false) options.hasGeo = false;
  if (args.geoBounds && typeof args.geoBounds === 'object') {
    const b = args.geoBounds as Record<string, unknown>;
    if (
      typeof b.north === 'number' &&
      typeof b.south === 'number' &&
      typeof b.east === 'number' &&
      typeof b.west === 'number'
    ) {
      options.geoBounds = { north: b.north, south: b.south, east: b.east, west: b.west };
    }
  }

  return options;
}
