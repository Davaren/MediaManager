import type { PhotoSection, PhotoSummary } from '../shared/types';

export function applySync(
  prev: Map<string, PhotoSummary>,
  delta: { added: PhotoSummary[]; updated: PhotoSummary[]; removed: string[] },
): Map<string, PhotoSummary> {
  if (delta.removed.length === 0 && delta.updated.length === 0 && delta.added.length === 0) {
    return prev;
  }
  const next = new Map(prev);
  for (const id of delta.removed) next.delete(id);
  for (const p of delta.updated) next.set(p.id, p);
  for (const p of delta.added) next.set(p.id, p);
  return next;
}

export function applyAiPatches(
  prev: Map<string, PhotoSummary>,
  patches: PhotoSummary[],
): Map<string, PhotoSummary> {
  if (patches.length === 0) return prev;
  const next = new Map(prev);
  for (const patch of patches) {
    const existing = next.get(patch.id);
    if (existing) next.set(patch.id, { ...existing, analysis: patch.analysis });
    else next.set(patch.id, patch);
  }
  return next;
}

export function applyAiToSections(sections: PhotoSection[], patches: PhotoSummary[]): PhotoSection[] {
  if (patches.length === 0) return sections;
  const byId = new Map(patches.map((p) => [p.id, p]));
  return sections.map((section) => ({
    ...section,
    photos: section.photos.map((photo) => {
      const patch = byId.get(photo.id);
      return patch ? { ...photo, analysis: patch.analysis } : photo;
    }),
  }));
}
