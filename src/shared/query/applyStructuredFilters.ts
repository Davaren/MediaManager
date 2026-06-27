import type { PhotoSummary, PhotosQueryOptions } from '../types';
import type { NsfwResolvedPhotosQueryOptions } from '../nsfwQueryPolicy';
import { photoMeetsRating } from '../photoRating';
import { assignedPeopleCount } from '../assignedPeopleCount';
import { NSFW_SUGGESTED_TAG } from '../nsfwFlag';

export type StructuredFilterDeps = {
  photoIdsByPerson?: (personId: string) => Iterable<string>;
  facesForPhoto?: (photoId: string) => Array<{ personId?: string | null }>;
  extraTagsForPhoto?: (photoId: string) => string[];
};

function collectPhotoTags(photo: PhotoSummary, deps: StructuredFilterDeps): string[] {
  const meta = photo.metadata?.tags?.map((t) => t.toLowerCase()) ?? [];
  const scene = photo.analysis?.sceneTags?.map((t) => t.toLowerCase()) ?? [];
  const extra = deps.extraTagsForPhoto?.(photo.id).map((t) => t.toLowerCase()) ?? [];
  const tags = [...meta, ...scene, ...extra];
  if (photo.analysis?.isNsfw && !tags.includes(NSFW_SUGGESTED_TAG)) {
    tags.push(NSFW_SUGGESTED_TAG);
  }
  return tags;
}

function allowedPhotoIdsForPersonFilter(
  personIds: string[],
  personMatch: PhotosQueryOptions['personMatch'],
  photoIdsByPerson: (personId: string) => Iterable<string>,
): Set<string> {
  const perPerson = personIds.map((id) => new Set(photoIdsByPerson(id)));
  if (perPerson.length === 0) return new Set();

  if (personMatch === 'all') {
    let result = perPerson[0]!;
    for (let i = 1; i < perPerson.length; i++) {
      result = new Set([...result].filter((id) => perPerson[i]!.has(id)));
    }
    return result;
  }

  const union = new Set<string>();
  for (const set of perPerson) {
    for (const id of set) union.add(id);
  }
  return union;
}

function captionMatches(photo: PhotoSummary, query: string): boolean {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${photo.metadata?.caption ?? ''} ${photo.metadata?.notes ?? ''}`.toLowerCase();
  return tokens.every((t) => hay.includes(t));
}

export function applyStructuredFilters(
  photos: PhotoSummary[],
  options: Pick<
    NsfwResolvedPhotosQueryOptions,
    | 'personIds'
    | 'personMatch'
    | 'excludePersonIds'
    | 'tags'
    | 'tagMatch'
    | 'hasFaces'
    | 'hideNsfw'
    | 'nsfwOnly'
    | 'mappedPeopleCount'
    | 'minRating'
    | 'maxRating'
    | 'captionSearch'
    | 'captionTagOr'
  >,
  deps: StructuredFilterDeps = {},
): PhotoSummary[] {
  let filtered = photos;

  if (options.hasFaces) {
    filtered = filtered.filter((p) => (p.analysis?.faceCount ?? 0) > 0);
  }

  if (options.hideNsfw) {
    filtered = filtered.filter((p) => {
      const tags = collectPhotoTags(p, deps);
      return !tags.includes(NSFW_SUGGESTED_TAG);
    });
  }

  if (options.nsfwOnly) {
    filtered = filtered.filter((p) => {
      const tags = collectPhotoTags(p, deps);
      return tags.includes(NSFW_SUGGESTED_TAG);
    });
  }

  if (options.mappedPeopleCount !== undefined && deps.facesForPhoto) {
    filtered = filtered.filter(
      (p) => assignedPeopleCount(deps.facesForPhoto!(p.id)) === options.mappedPeopleCount,
    );
  }

  if (options.minRating !== undefined || options.maxRating !== undefined) {
    filtered = filtered.filter((p) =>
      photoMeetsRating(p.metadata, options.minRating, options.maxRating),
    );
  }

  if (options.personIds && options.personIds.length > 0 && deps.photoIdsByPerson) {
    const personMatch =
      options.personMatch ?? (options.personIds.length > 1 ? 'all' : undefined);
    const allowed = allowedPhotoIdsForPersonFilter(
      options.personIds,
      personMatch,
      deps.photoIdsByPerson,
    );
    filtered = filtered.filter((p) => allowed.has(p.id));
  }

  if (options.excludePersonIds?.length && deps.photoIdsByPerson) {
    const excluded = allowedPhotoIdsForPersonFilter(
      options.excludePersonIds,
      'any',
      deps.photoIdsByPerson,
    );
    filtered = filtered.filter((p) => !excluded.has(p.id));
  }

  if (options.tags && options.tags.length > 0) {
    const required = options.tags.map((t) => t.toLowerCase());
    const tagMatch = options.tagMatch ?? 'all';
    filtered = filtered.filter((p) => {
      const all = collectPhotoTags(p, deps);
      if (tagMatch === 'any') {
        return required.some((tag) => all.includes(tag));
      }
      return required.every((tag) => all.includes(tag));
    });
  }

  if (options.captionSearch?.trim()) {
    const captionHits = filtered.filter((p) => captionMatches(p, options.captionSearch!));
    if (options.captionTagOr && options.tags?.length) {
      const tagMatch = options.tagMatch ?? 'any';
      const tagHits = filtered.filter((p) => {
        const all = collectPhotoTags(p, deps);
        const required = options.tags!.map((t) => t.toLowerCase());
        if (tagMatch === 'any') return required.some((tag) => all.includes(tag));
        return required.every((tag) => all.includes(tag));
      });
      const union = new Set([...captionHits, ...tagHits].map((p) => p.id));
      filtered = filtered.filter((p) => union.has(p.id));
    } else {
      filtered = captionHits;
    }
  }

  return filtered;
}
