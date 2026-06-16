import type { GroupBy, PhotoSection, PhotoSummary, SectionBoundary } from './types';
import { groupTitle } from './photosQuery';

export type { SectionBoundary };

export function computeSectionBoundaries(
  photos: PhotoSummary[],
  groupBy: GroupBy,
): SectionBoundary[] {
  if (groupBy === 'none' || photos.length === 0) return [];
  const boundaries: SectionBoundary[] = [];
  let offset = 0;
  let currentTitle = groupTitle(photos[0]!, groupBy);
  boundaries.push({ flatOffset: 0, title: currentTitle });
  for (let i = 1; i < photos.length; i++) {
    const title = groupTitle(photos[i]!, groupBy);
    if (title !== currentTitle) {
      offset = i;
      currentTitle = title;
      boundaries.push({ flatOffset: offset, title });
    }
  }
  return boundaries;
}

export function computeSectionBoundariesFromIds(
  sortedIds: string[],
  summaries: Map<string, PhotoSummary>,
  groupBy: GroupBy,
): SectionBoundary[] {
  const photos = sortedIds
    .map((id) => summaries.get(id))
    .filter((p): p is PhotoSummary => !!p);
  return computeSectionBoundaries(photos, groupBy);
}

export function sectionsForWindow(
  sortedIds: string[],
  summaries: Map<string, PhotoSummary>,
  boundaries: SectionBoundary[],
  offset: number,
  limit: number,
  groupBy: GroupBy,
): PhotoSection[] {
  const windowIds = sortedIds.slice(offset, offset + limit);
  if (windowIds.length === 0) return [];

  if (groupBy === 'none') {
    const photos = windowIds
      .map((id) => summaries.get(id))
      .filter((p): p is PhotoSummary => !!p);
    return [{ title: '', photos }];
  }

  const sections: PhotoSection[] = [];
  let current: PhotoSection | null = null;
  for (let i = 0; i < windowIds.length; i++) {
    const flatIndex = offset + i;
    const photo = summaries.get(windowIds[i]!);
    if (!photo) continue;
    const title = boundaryTitleAt(boundaries, flatIndex, photo, groupBy);
    if (!current || current.title !== title) {
      current = { title, photos: [] };
      sections.push(current);
    }
    current.photos.push(photo);
  }
  return sections;
}

function boundaryTitleAt(
  boundaries: SectionBoundary[],
  flatIndex: number,
  photo: PhotoSummary,
  groupBy: GroupBy,
): string {
  let title = groupTitle(photo, groupBy);
  for (const boundary of boundaries) {
    if (boundary.flatOffset <= flatIndex) title = boundary.title;
    else break;
  }
  return title;
}

export function boundaryTitleForIndex(
  boundaries: SectionBoundary[],
  flatIndex: number,
): string {
  let title = boundaries[0]?.title ?? '';
  for (const boundary of boundaries) {
    if (boundary.flatOffset <= flatIndex) title = boundary.title;
    else break;
  }
  return title;
}
