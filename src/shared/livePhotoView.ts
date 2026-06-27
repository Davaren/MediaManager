import type { PhotoSummary } from './types';
import { effectiveMediaKind, isFaceAnalyzableMedia } from './mediaKind';

export type LivePhotoViewResolve = (id: string) => PhotoSummary | undefined;

export type LivePhotoLinkFields = Pick<
  PhotoSummary,
  'id' | 'kind' | 'ext' | 'isLivePhoto' | 'livePhotoRole' | 'livePhotoCompanionId'
>;

const MAX_COMPANION_HOPS = 4;

export function isLivePhotoCompanionPhoto(
  photo: LivePhotoLinkFields | undefined,
  resolve?: LivePhotoViewResolve,
): boolean {
  if (!photo?.livePhotoCompanionId || photo.livePhotoCompanionId === photo.id) return false;
  if (photo.livePhotoRole === 'companion') return true;
  if (effectiveMediaKind(photo) !== 'video') return false;
  if (!resolve) return true;
  const linked = resolve(photo.livePhotoCompanionId);
  return !!(
    linked &&
    linked.id !== photo.id &&
    (linked.isLivePhoto || linked.livePhotoRole === 'primary' || effectiveMediaKind(linked) === 'photo')
  );
}

export function isHiddenLivePhotoCompanion(
  photo: PhotoSummary | undefined,
  resolve?: LivePhotoViewResolve,
): boolean {
  return isLivePhotoCompanionPhoto(photo, resolve);
}

/** Canonical grid selection id — always the primary still for live photo bundles. */
export function normalizeLivePhotoSelectionId(
  photo: PhotoSummary | undefined,
  photoId: string,
  resolve?: LivePhotoViewResolve,
): string {
  return primaryLivePhotoViewId(photo, resolve) ?? photoId;
}

/** Map companion rows to their primary still and dedupe bundle members. */
export function normalizeLivePhotoSelectionIds(
  ids: Iterable<string>,
  resolve: LivePhotoViewResolve,
): string[] {
  const out = new Set<string>();
  for (const id of ids) {
    out.add(normalizeLivePhotoSelectionId(resolve(id), id, resolve));
  }
  return [...out];
}

/** Drop companion motion files from viewer navigation when the hide setting is on. */
export function filterHiddenLivePhotoCompanionIds(
  ids: string[],
  resolve: LivePhotoViewResolve,
  hideCompanions: boolean,
): string[] {
  if (!hideCompanions) return ids;
  return ids.filter((id) => !isHiddenLivePhotoCompanion(resolve(id), resolve));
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

    if (!isLivePhotoCompanionPhoto(current, resolve)) {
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

/** Still image id for avatar crop UI — uses the primary still when the face is on a live companion video. */
export function avatarCropPhotoId(
  photo: LivePhotoLinkFields | undefined,
  resolve?: LivePhotoViewResolve,
): string | undefined {
  if (!photo) return undefined;
  return primaryLivePhotoViewId(photo, resolve) ?? photo.id;
}

export interface LivePhotoBundle {
  primary: PhotoSummary;
  companion?: PhotoSummary;
}

/** Resolve a live photo row to its primary still and optional motion companion. */
export function resolveLivePhotoBundle(
  photo: PhotoSummary | undefined,
  resolve?: LivePhotoViewResolve,
): LivePhotoBundle | undefined {
  if (!photo) return undefined;

  if (isLivePhotoCompanionPhoto(photo, resolve)) {
    const primaryId = primaryLivePhotoViewId(photo, resolve) ?? photo.livePhotoCompanionId;
    if (!primaryId || primaryId === photo.id) {
      return { primary: photo };
    }
    const primary = resolve?.(primaryId);
    if (!primary) {
      return { primary: photo };
    }
    return { primary, companion: photo };
  }

  const companionId = photo.livePhotoCompanionId;
  if (
    companionId &&
    companionId !== photo.id &&
    (photo.isLivePhoto || photo.livePhotoRole === 'primary')
  ) {
    return { primary: photo, companion: resolve?.(companionId) };
  }

  return { primary: photo };
}

/** Primary still record for display-oriented actions (edit, repair, metadata, etc.). */
export function primaryLivePhotoForDisplay(
  photo: PhotoSummary | undefined,
  resolve?: LivePhotoViewResolve,
): PhotoSummary | undefined {
  return resolveLivePhotoBundle(photo, resolve)?.primary ?? photo;
}

/** Expand selection ids so AI analyze covers both the still and motion video in each live bundle. */
export function expandLivePhotoAnalyzeIds(
  ids: Iterable<string>,
  resolve: LivePhotoViewResolve,
): string[] {
  const out = new Set<string>();
  for (const id of ids) {
    const photo = resolve(id);
    if (!photo) continue;
    const bundle = resolveLivePhotoBundle(photo, resolve);
    if (!bundle) continue;
    if (isFaceAnalyzableMedia(bundle.primary)) out.add(bundle.primary.id);
    if (bundle.companion && isFaceAnalyzableMedia(bundle.companion)) {
      out.add(bundle.companion.id);
    }
  }
  return [...out];
}
