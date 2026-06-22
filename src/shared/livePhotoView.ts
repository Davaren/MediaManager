import type { PhotoSummary } from './types';

export type LivePhotoViewResolve = (id: string) => PhotoSummary | undefined;

const MAX_COMPANION_HOPS = 4;

export function isHiddenLivePhotoCompanion(photo: PhotoSummary | undefined): boolean {
  return photo?.livePhotoRole === 'companion';
}

/** Drop companion motion files from viewer navigation when the hide setting is on. */
export function filterHiddenLivePhotoCompanionIds(
  ids: string[],
  resolve: LivePhotoViewResolve,
  hideCompanions: boolean,
): string[] {
  if (!hideCompanions) return ids;
  return ids.filter((id) => !isHiddenLivePhotoCompanion(resolve(id)));
}

/**
 * When a companion row is opened, view the linked primary still instead.
 * Optional resolve follows companion links with cycle detection so broken
 * metadata cannot ping-pong view ids.
 */
export function primaryLivePhotoViewId(
  photo: PhotoSummary | undefined,
  resolve?: LivePhotoViewResolve,
): string | undefined {
  if (!photo) return undefined;

  let current = photo;
  const visited = new Set<string>();

  for (let hop = 0; hop < MAX_COMPANION_HOPS; hop++) {
    if (visited.has(current.id)) return photo.id;
    visited.add(current.id);

    if (current.livePhotoRole !== 'companion' || !current.livePhotoCompanionId) {
      return current.id;
    }

    const nextId = current.livePhotoCompanionId;
    if (nextId === current.id) return photo.id;

    if (!resolve) return nextId;

    const next = resolve(nextId);
    if (!next) return nextId;
    current = next;
  }

  return photo.id;
}
