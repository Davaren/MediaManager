import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useModalFocusTrap } from '../../../hooks/useModalFocusTrap';
import { IconClose, IconMaximize } from '../../../components/viewer/ViewerIcons';

interface Props {
  open: boolean;
  onClose: () => void;
  url: string;
  kind: 'image' | 'video';
  prompt?: string;
}

export default function GeneratedMediaLightbox({ open, onClose, url, kind, prompt }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap({ open, onClose, panelRef, lockBodyScroll: true });

  useEffect(() => {
    if (open) return;
    if (stageRef.current && document.fullscreenElement === stageRef.current) {
      void document.exitFullscreen?.().catch(() => {});
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (stageRef.current && document.fullscreenElement === stageRef.current) {
        void document.exitFullscreen?.().catch(() => {});
      }
    };
  }, []);

  const toggleFullscreen = () => {
    const stage = stageRef.current;
    if (!stage) return;
    if (document.fullscreenElement === stage) {
      void document.exitFullscreen?.().catch(() => {});
    } else {
      void stage.requestFullscreen?.().catch(() => {});
    }
  };

  if (!open) return null;

  const title =
    prompt?.trim() || (kind === 'video' ? 'Generated video' : 'Generated image');

  return createPortal(
    <div
      ref={panelRef}
      className="generated-media-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <header className="generated-media-lightbox-header">
        <p className="generated-media-lightbox-title">{title}</p>
        <div className="generated-media-lightbox-header-actions">
          <button
            type="button"
            className="viewer-icon-btn"
            onClick={toggleFullscreen}
            aria-label="Fullscreen"
          >
            <IconMaximize />
          </button>
          <button type="button" className="viewer-icon-btn" onClick={onClose} aria-label="Close">
            <IconClose />
          </button>
        </div>
      </header>
      <div
        ref={stageRef}
        className="generated-media-lightbox-stage"
        onClick={(e) => e.stopPropagation()}
      >
        {kind === 'video' ? (
          <video
            src={url}
            controls
            playsInline
            autoPlay
            className="generated-media-lightbox-media"
          />
        ) : (
          <img src={url} alt={title} className="generated-media-lightbox-media" />
        )}
      </div>
    </div>,
    document.body,
  );
}
