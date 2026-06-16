import { useCallback, useState } from 'react';

export function useViewerSession(onOpenLightbox: (photoId: string) => void) {
  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null);
  const [lightboxPhotoId, setLightboxPhotoId] = useState<string | null>(null);
  const [previewPanelOpen, setPreviewPanelOpen] = useState(false);

  const openPreview = useCallback((photoId: string) => {
    setPreviewPhotoId(photoId);
    setPreviewPanelOpen(true);
  }, []);

  const openLightbox = useCallback(
    (photoId: string) => {
      setLightboxPhotoId(photoId);
      onOpenLightbox(photoId);
    },
    [onOpenLightbox],
  );

  const closeLightbox = useCallback(() => {
    setLightboxPhotoId(null);
  }, []);

  return {
    previewPhotoId,
    setPreviewPhotoId,
    lightboxPhotoId,
    setLightboxPhotoId,
    previewPanelOpen,
    setPreviewPanelOpen,
    openPreview,
    openLightbox,
    closeLightbox,
  };
}
