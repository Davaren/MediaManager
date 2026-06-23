export type ReloadFaceOverlayFn = (photoId?: string) => void;
export type PreviewDetailsRequestedFn = (tab?: string, expanded?: boolean) => void;

export const viewerOrchestrationRefs = {
  reloadFaceOverlay: { current: null as ReloadFaceOverlayFn | null },
  handlePreviewDetailsRequested: { current: null as PreviewDetailsRequestedFn | null },
};

/** Gate face-overlay reload to the photo currently open in a viewer. */
export function shouldReloadFaceOverlay(openPhotoId: string | null, targetPhotoId?: string): boolean {
  if (targetPhotoId != null && openPhotoId != null && targetPhotoId !== openPhotoId) return false;
  return true;
}
