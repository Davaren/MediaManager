import type { PhotoSummary, PhotosQueryOptions } from '../../../src/shared/types';
import { getAnalysisStore } from './analysisStore';
import { ensureCachedAiSummary } from './aiSummaryCompute';
import { getFacesStore } from './facesStore';

export { rebuildAiSummaryForPhoto } from './aiSummaryCompute';

export function enrichSummary(photo: PhotoSummary): PhotoSummary {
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
  let filtered = photos;

  if (options.hasFaces) {
    filtered = filtered.filter((p) => (p.analysis?.faceCount ?? 0) > 0);
  }

  if (options.personIds && options.personIds.length > 0) {
    const personSet = new Set(options.personIds);
    const facesStore = getFacesStore();
    const allowedPhotoIds = new Set<string>();
    for (const personId of personSet) {
      for (const photoId of facesStore.getPhotoIdsByPerson(personId)) {
        allowedPhotoIds.add(photoId);
      }
    }
    filtered = filtered.filter((p) => allowedPhotoIds.has(p.id));
  }

  if (options.tags && options.tags.length > 0) {
    const tagSet = new Set(options.tags.map((t) => t.toLowerCase()));
    const analysisStore = getAnalysisStore();
    filtered = filtered.filter((p) => {
      const metaTags = p.metadata?.tags?.map((t) => t.toLowerCase()) ?? [];
      const analysis = analysisStore.get(p.id);
      const suggested = analysis?.suggestedTags.map((t) => t.toLowerCase()) ?? [];
      const scene = analysis?.sceneTags.map((t) => t.tag.toLowerCase()) ?? [];
      const all = [...metaTags, ...suggested, ...scene];
      return [...tagSet].every((t) => all.includes(t));
    });
  }

  return filtered;
}
