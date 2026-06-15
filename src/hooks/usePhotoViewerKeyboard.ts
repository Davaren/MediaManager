import { useEffect } from 'react';
import { shouldIgnoreAppShortcuts } from '../keyboard';

export interface PhotoViewerKeyboardHandlers {
  onPrev?: () => void;
  onNext?: () => void;
  onClose?: () => void;
  onFullscreen?: () => void;
  onEdit?: () => void;
  onToggleTag?: () => void;
  onToggleInfo?: () => void;
  onToggleSlideshow?: () => void;
  onToggleFaceBoxes?: () => void;
  onAnalyze?: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
  onFocusMetadata?: () => void;
  canPrev?: boolean;
  canNext?: boolean;
  canSlideshow?: boolean;
  enabled?: boolean;
}

export function usePhotoViewerKeyboard(handlers: PhotoViewerKeyboardHandlers) {
  const { enabled = true } = handlers;

  useEffect(() => {
    if (!enabled) return;

    const onKey = (e: KeyboardEvent) => {
      if (shouldIgnoreAppShortcuts(e)) return;

      if (e.key === 'Escape' && handlers.onClose) {
        handlers.onClose();
      } else if (e.key === 'ArrowLeft' && handlers.onPrev && handlers.canPrev !== false) {
        handlers.onPrev();
      } else if (e.key === 'ArrowRight' && handlers.onNext && handlers.canNext !== false) {
        handlers.onNext();
      } else if ((e.key === 'f' || e.key === 'F') && handlers.onFullscreen) {
        handlers.onFullscreen();
      } else if ((e.key === 'e' || e.key === 'E') && handlers.onEdit) {
        handlers.onEdit();
      } else if ((e.key === 't' || e.key === 'T') && handlers.onToggleTag) {
        handlers.onToggleTag();
      } else if ((e.key === 'i' || e.key === 'I') && handlers.onToggleInfo) {
        handlers.onToggleInfo();
      } else if ((e.key === 'b' || e.key === 'B') && handlers.onToggleFaceBoxes) {
        handlers.onToggleFaceBoxes();
      } else if ((e.key === 'a' || e.key === 'A') && handlers.onAnalyze) {
        handlers.onAnalyze();
      } else if (e.key === ' ' && handlers.onToggleSlideshow && handlers.canSlideshow) {
        e.preventDefault();
        handlers.onToggleSlideshow();
      } else if ((e.key === '+' || e.key === '=') && handlers.onZoomIn) {
        handlers.onZoomIn();
      } else if ((e.key === '-' || e.key === '_') && handlers.onZoomOut) {
        handlers.onZoomOut();
      } else if (e.key === '0' && handlers.onZoomReset) {
        handlers.onZoomReset();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, handlers]);
}
