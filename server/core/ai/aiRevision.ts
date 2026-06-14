let aiRevision = 0;
const photoRevisions = new Map<string, number>();

export function getAiRevision(): number {
  return aiRevision;
}

export function bumpAiRevision(photoId: string): number {
  aiRevision += 1;
  photoRevisions.set(photoId, aiRevision);
  return aiRevision;
}

export function getPhotoIdsChangedSince(sinceRevision: number): string[] {
  const ids: string[] = [];
  for (const [photoId, rev] of photoRevisions) {
    if (rev > sinceRevision) ids.push(photoId);
  }
  return ids;
}

