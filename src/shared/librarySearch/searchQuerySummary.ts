import { describeDateRange } from '../dateRangeQuery';
import type { PersonWithStats, ManagedLocation } from '../types';
import type { LibrarySearchState } from './librarySearchState';
import { personNamesFromIds } from './personResolve';

export type SearchQueryChip =
  | {
      key: string;
      label: string;
      clear:
        | keyof LibrarySearchState
        | 'search'
        | 'date'
        | 'resultLimit'
        | 'captionSearch'
        | 'mappedPeopleCount'
        | 'minRating'
        | 'locationIds'
        | 'excludePersonIds'
        | 'placeSearch'
        | 'placeIds'
        | 'hasGeo'
        | 'geoBounds'
        | 'groupBy';
    };

export function searchQuerySummary(
  state: LibrarySearchState,
  people: PersonWithStats[] = [],
  locations: ManagedLocation[] = [],
): SearchQueryChip[] {
  const chips: SearchQueryChip[] = [];

  if (state.search?.trim()) {
    chips.push({ key: 'search', label: `"${state.search.trim()}"`, clear: 'search' });
  }

  if (state.captionSearch?.trim()) {
    chips.push({
      key: 'caption',
      label: `Caption: "${state.captionSearch.trim()}"`,
      clear: 'captionSearch',
    });
  }

  if (state.personIds?.length) {
    const names = personNamesFromIds(state.personIds, people);
    const joiner =
      state.personMatch === 'any'
        ? ' or '
        : (state.personIds.length ?? 0) > 1 || state.personMatch === 'all'
          ? ' & '
          : ' or ';
    let label = names.join(joiner);
    if (state.excludePersonIds?.length) {
      const excluded = personNamesFromIds(state.excludePersonIds, people);
      label += ` without ${excluded.join(' & ')}`;
    }
    chips.push({ key: 'person', label, clear: 'personIds' });
  }

  if (state.mappedPeopleCount !== undefined) {
    const label =
      state.mappedPeopleCount === 1
        ? 'Alone'
        : `${state.mappedPeopleCount} people tagged`;
    chips.push({ key: 'count', label, clear: 'mappedPeopleCount' });
  }

  if (state.minRating !== undefined || state.maxRating !== undefined) {
    const min = state.minRating;
    const max = state.maxRating;
    let label = '★';
    if (min !== undefined && max !== undefined && min === max) label += `${min} only`;
    else if (min !== undefined && max === undefined) label += `${min}+`;
    else if (min !== undefined && max !== undefined) label += `${min}–${max}`;
    else if (max !== undefined) label += `≤${max}`;
    chips.push({ key: 'rating', label, clear: 'minRating' });
  }

  if (state.tags?.length) {
    const joiner = state.tagMatch === 'any' ? ' or ' : ' & ';
    if (state.tagMatch === 'any' && state.tags.length > 1) {
      chips.push({ key: 'tags', label: state.tags.join(joiner), clear: 'tags' });
    } else {
      for (const tag of state.tags) {
        chips.push({ key: `tag-${tag}`, label: tag, clear: 'tags' });
      }
    }
  }

  if (state.hasFaces) {
    chips.push({ key: 'faces', label: 'Has faces', clear: 'hasFaces' });
  }

  if (state.hideNsfw) {
    chips.push({ key: 'hide-nsfw', label: 'Hide NSFW', clear: 'hideNsfw' });
  }

  if (state.nsfwOnly) {
    chips.push({ key: 'nsfw-only', label: 'NSFW only', clear: 'nsfwOnly' });
  }

  if (state.kind && state.kind !== 'all') {
    const labels: Record<string, string> = {
      photo: 'Photos',
      video: 'Videos',
      audio: 'Audio',
    };
    chips.push({ key: 'kind', label: labels[state.kind] ?? state.kind, clear: 'kind' });
  }

  if (state.backupSource && state.backupSource !== 'all') {
    const labels: Record<string, string> = {
      camera: 'Camera roll',
      messages: 'Messages',
      music: 'Music',
    };
    chips.push({
      key: 'backup',
      label: labels[state.backupSource] ?? state.backupSource,
      clear: 'backupSource',
    });
  }

  if (state.locationIds?.length && locations.length > 0) {
    const labels = state.locationIds
      .map((id) => locations.find((l) => l.id === id))
      .filter((l): l is ManagedLocation => Boolean(l))
      .map((l) => l.label || l.path);
    if (labels.length > 0) {
      chips.push({ key: 'folder', label: `Folder: ${labels.join(' & ')}`, clear: 'locationIds' });
    }
  }

  if (state.placeSearch?.trim()) {
    chips.push({ key: 'placeSearch', label: `Place: ${state.placeSearch}`, clear: 'placeSearch' });
  }

  if (state.placeIds?.length) {
    chips.push({ key: 'placeIds', label: `${state.placeIds.length} place(s)`, clear: 'placeIds' });
  }

  if (state.hasGeo === true) {
    chips.push({ key: 'hasGeo', label: 'Has GPS', clear: 'hasGeo' });
  } else if (state.hasGeo === false) {
    chips.push({ key: 'hasGeo', label: 'No GPS', clear: 'hasGeo' });
  }

  if (state.geoBounds) {
    chips.push({ key: 'geoBounds', label: 'Map area', clear: 'geoBounds' });
  }

  if (state.groupBy === 'country' || state.groupBy === 'city') {
    chips.push({
      key: 'groupBy',
      label: state.groupBy === 'country' ? 'Group: country' : 'Group: city',
      clear: 'groupBy',
    });
  }

  if (state.dateFromMs !== undefined || state.dateToMs !== undefined) {
    chips.push({
      key: 'date',
      label: describeDateRange({ dateFromMs: state.dateFromMs, dateToMs: state.dateToMs }),
      clear: 'date',
    });
  }

  if (state.resultLimit) {
    const prefix = state.recencyIntent ? 'Most recent ' : 'Top ';
    chips.push({
      key: 'limit',
      label: `${prefix}${state.resultLimit}`,
      clear: 'resultLimit',
    });
  }

  return chips;
}

export function searchQuerySummaryLabels(
  state: LibrarySearchState,
  people: PersonWithStats[] = [],
  locations: ManagedLocation[] = [],
): string[] {
  return searchQuerySummary(state, people, locations).map((c) => c.label);
}

export function kindAwareMediaLabel(kind: LibrarySearchState['kind'], count: number): string {
  if (kind === 'video') return `${count} video${count === 1 ? '' : 's'}`;
  if (kind === 'audio') return `${count} audio file${count === 1 ? '' : 's'}`;
  if (kind === 'photo') return `${count} photo${count === 1 ? '' : 's'}`;
  return `${count} item${count === 1 ? '' : 's'}`;
}
