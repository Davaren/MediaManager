let aiRevision = 0;
const photoRevisions = new Map<string, number>();

const MAX_PHOTO_REVISION_ENTRIES = 50_000;

export function getAiRevision(): number {
  return aiRevision;
}

export function bumpAiRevision(photoId: string): number {
  aiRevision += 1;
  photoRevisions.set(photoId, aiRevision);
  prunePhotoRevisions();
  return aiRevision;
}

function prunePhotoRevisions(): void {
  if (photoRevisions.size <= MAX_PHOTO_REVISION_ENTRIES) return;
  const watermark = aiRevision - MAX_PHOTO_REVISION_ENTRIES;
  for (const [photoId, rev] of photoRevisions) {
    if (rev <= watermark) photoRevisions.delete(photoId);
  }
}

export function getPhotoIdsChangedSince(sinceRevision: number): string[] {
  const ids: string[] = [];
  for (const [photoId, rev] of photoRevisions) {
    if (rev > sinceRevision) ids.push(photoId);
  }
  return ids;
}
