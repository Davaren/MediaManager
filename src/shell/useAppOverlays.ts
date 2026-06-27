import { useCallback, useState } from 'react';
import type { PhotoRecord } from '../shared/types';

export type AppOverlay =
  | { type: 'lightbox'; photoId: string; highlightFaceIds?: string[] }
  | { type: 'editor'; photo: PhotoRecord }
  | { type: 'sendToFolder'; photoIds: string[] }
  | { type: 'assistant' }
  | null;

export function useAppOverlays() {
  const [overlay, setOverlay] = useState<AppOverlay>(null);

  const closeOverlay = useCallback(() => setOverlay(null), []);

  const openLightbox = useCallback((photoId: string, opts?: { highlightFaceIds?: string[] }) => {
    setOverlay({ type: 'lightbox', photoId, highlightFaceIds: opts?.highlightFaceIds });
  }, []);

  const setLightboxPhotoId = useCallback((photoId: string | null) => {
    if (photoId == null) {
      setOverlay((current) => (current?.type === 'lightbox' ? null : current));
      return;
    }
    setOverlay((current) =>
      current?.type === 'lightbox'
        ? { ...current, photoId }
        : { type: 'lightbox', photoId },
    );
  }, []);

  const setLightboxHighlightFaceIds = useCallback((highlightFaceIds: string[] | undefined) => {
    setOverlay((current) =>
      current?.type === 'lightbox' ? { ...current, highlightFaceIds } : current,
    );
  }, []);

  const openEditor = useCallback((photo: PhotoRecord) => {
    setOverlay({ type: 'editor', photo });
  }, []);

  const setEditorPhoto = useCallback((photo: PhotoRecord | null) => {
    if (photo == null) {
      setOverlay((current) => (current?.type === 'editor' ? null : current));
      return;
    }
    setOverlay({ type: 'editor', photo });
  }, []);

  const openSendToFolder = useCallback((photoIds: string[]) => {
    setOverlay({ type: 'sendToFolder', photoIds });
  }, []);

  const setSendToFolderIds = useCallback((photoIds: string[] | null) => {
    if (photoIds == null) {
      setOverlay((current) => (current?.type === 'sendToFolder' ? null : current));
      return;
    }
    setOverlay({ type: 'sendToFolder', photoIds });
  }, []);

  const openAssistant = useCallback(() => {
    setOverlay({ type: 'assistant' });
  }, []);

  const setAssistantOpen = useCallback((open: boolean) => {
    setOverlay((current) => {
      if (open) return { type: 'assistant' };
      return current?.type === 'assistant' ? null : current;
    });
  }, []);

  const toggleAssistant = useCallback(() => {
    setOverlay((current) => (current?.type === 'assistant' ? null : { type: 'assistant' }));
  }, []);

  const lightboxPhotoId = overlay?.type === 'lightbox' ? overlay.photoId : null;
  const lightboxHighlightFaceIds =
    overlay?.type === 'lightbox' ? overlay.highlightFaceIds : undefined;
  const editorPhoto = overlay?.type === 'editor' ? overlay.photo : null;
  const sendToFolderIds = overlay?.type === 'sendToFolder' ? overlay.photoIds : null;
  const assistantOpen = overlay?.type === 'assistant';

  return {
    overlay,
    closeOverlay,
    openLightbox,
    lightboxPhotoId,
    setLightboxPhotoId,
    lightboxHighlightFaceIds,
    setLightboxHighlightFaceIds,
    openEditor,
    setEditorPhoto,
    editorPhoto,
    openSendToFolder,
    setSendToFolderIds,
    sendToFolderIds,
    openAssistant,
    setAssistantOpen,
    toggleAssistant,
    assistantOpen,
  };
}
