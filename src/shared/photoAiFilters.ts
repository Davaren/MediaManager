import type { PersonMatchMode, PhotoSummary, PhotosQueryOptions } from './types';

export type PhotoAiFilterDeps = {
  photoIdsByPerson?: (personId: string) => Iterable<string>;
  extraTagsForPhoto?: (photoId: string) => string[];
};

function collectPhotoTags(photo: PhotoSummary, deps: PhotoAiFilterDeps): string[] {
  const meta = photo.metadata?.tags?.map((t) => t.toLowerCase()) ?? [];
  const scene = photo.analysis?.sceneTags?.map((t) => t.toLowerCase()) ?? [];
  const extra = deps.extraTagsForPhoto?.(photo.id).map((t) => t.toLowerCase()) ?? [];
  return [...meta, ...scene, ...extra];
}

function allowedPhotoIdsForPersonFilter(
  personIds: string[],
  personMatch: PersonMatchMode | undefined,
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

export function applyPhotoAiFilters(
  photos: PhotoSummary[],
  options: Pick<PhotosQueryOptions, 'personIds' | 'personMatch' | 'tags' | 'hasFaces'>,
  deps: PhotoAiFilterDeps = {},
): PhotoSummary[] {
  let filtered = photos;

  if (options.hasFaces) {
    filtered = filtered.filter((p) => (p.analysis?.faceCount ?? 0) > 0);
  }

  if (options.personIds && options.personIds.length > 0 && deps.photoIdsByPerson) {
    const allowed = allowedPhotoIdsForPersonFilter(
      options.personIds,
      options.personMatch,
      deps.photoIdsByPerson,
    );
    filtered = filtered.filter((p) => allowed.has(p.id));
  }

  if (options.tags && options.tags.length > 0) {
    const required = options.tags.map((t) => t.toLowerCase());
    filtered = filtered.filter((p) => {
      const all = collectPhotoTags(p, deps);
      return required.every((tag) => all.includes(tag));
    });
  }

  return filtered;
}
