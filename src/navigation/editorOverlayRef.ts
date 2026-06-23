import type { PhotoRecord } from '../shared/types';

interface EditorOverlayHandlers {
  openPhoto: (photo: PhotoRecord) => void;
}

const handlersRef: { current: EditorOverlayHandlers | null } = { current: null };

export function registerEditorOverlay(handlers: EditorOverlayHandlers): void {
  handlersRef.current = handlers;
}

export function unregisterEditorOverlay(): void {
  handlersRef.current = null;
}

export function openPhotoInEditor(photo: PhotoRecord): void {
  handlersRef.current?.openPhoto(photo);
}
