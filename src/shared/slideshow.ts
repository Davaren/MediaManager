export const SLIDESHOW_INTERVALS = [2, 3, 5, 10] as const;
export const DEFAULT_SLIDESHOW_SECONDS = 3;

/** Resolve slideshow start photo and scope from selection vs visible list. */
export function resolveSlideshowScope(
  startAtId: string,
  visibleIds: string[],
  scopedIds: string[],
  selectedCount: number,
  orderPhotoIds?: (ids: string[]) => string[],
): { startId: string; scopeIds: string[] } {
  const scoped =
    selectedCount > 1 && orderPhotoIds ? orderPhotoIds(scopedIds) : visibleIds;
  const startId = scoped.includes(startAtId) ? startAtId : scoped[0];
  return { startId, scopeIds: scoped };
}
