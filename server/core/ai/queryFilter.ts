import type { PhotoSummary, PhotosQueryOptions } from '../../../src/shared/types';
import { applyPhotoAiFilters } from '../../../src/shared/photoAiFilters';
import { getAnalysisStore } from './analysisStore';
import { ensureCachedAiSummary } from './aiSummaryCompute';
import { getCachedAiSummary } from './aiSummaryCache';
import { getFacesStore } from './facesStore';

export { rebuildAiSummaryForPhoto } from './aiSummaryCompute';

/** Attach cached AI summary only — avoids blocking grid loads on uncached analysis I/O. */
export function enrichSummary(photo: PhotoSummary): PhotoSummary {
  const cached = getCachedAiSummary(photo.id);
  if (cached !== undefined) return { ...photo, analysis: cached };
  return photo;
}

/** Force-compute AI summary when filters or detail views need fresh analysis fields. */
export function enrichSummaryEager(photo: PhotoSummary): PhotoSummary {
  const analysis = ensureCachedAiSummary(photo.id);
  if (!analysis) return photo;
  return { ...photo, analysis };
}

export function collectSearchHaystack(photo: PhotoSummary): string[] {
  const parts: string[] = [];
  if (photo.name) parts.push(photo.name.toLowerCase());
  if (photo.metadata?.caption) parts.push(photo.metadata.caption.toLowerCase());
  if (photo.metadata?.notes) parts.push(photo.metadata.notes.toLowerCase());
  for (const tag of photo.metadata?.tags ?? []) parts.push(tag.toLowerCase());
  for (const name of photo.analysis?.personNames ?? []) parts.push(name.toLowerCase());
  for (const tag of photo.analysis?.sceneTags ?? []) parts.push(tag.toLowerCase());

  const analysis = getAnalysisStore().get(photo.id);
  for (const tag of analysis?.suggestedTags ?? []) parts.push(tag.toLowerCase());
  if (analysis?.ollamaCaption) parts.push(analysis.ollamaCaption.toLowerCase());

  return parts;
}

export function photoMatchesSearch(photo: PhotoSummary, query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;
  const tokens = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = collectSearchHaystack(photo);
  return tokens.every((token) => haystack.some((part) => part.includes(token)));
}

export function applyAiFilters(photos: PhotoSummary[], options: PhotosQueryOptions): PhotoSummary[] {
  const analysisStore = getAnalysisStore();
  const facesStore = getFacesStore();
  // extraTagsForPhoto is only consulted when a tag/NSFW filter is active. Resolve the
  // whole window's suggested tags in one batched query on first use instead of one
  // full analysis read per photo, but skip the work entirely when no tag filter runs.
  let suggestedTagsById: Map<string, string[]> | null = null;
  return applyPhotoAiFilters(photos, options, {
    photoIdsByPerson: (personId) => facesStore.getPhotoIdsByPerson(personId),
    extraTagsForPhoto: (photoId) => {
      if (!suggestedTagsById) {
        suggestedTagsById = analysisStore.getSuggestedTagsMany(photos.map((p) => p.id));
      }
      return suggestedTagsById.get(photoId) ?? [];
    },
  });
}
