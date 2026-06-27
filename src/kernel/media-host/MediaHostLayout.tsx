import type { ReactNode } from 'react';
import ResizeHandle from '../../components/ResizeHandle';
import type { MediaHostBodyProps, MediaHostPreviewPanelProps } from './types';

export function MediaHostPreviewPanel({
  open,
  compact,
  resize,
  showResizeHandle = true,
  desktopPreview,
  compactPreview,
}: Omit<MediaHostPreviewPanelProps, 'onClose'> & { desktopPreview: ReactNode; compactPreview?: ReactNode }) {
  if (!open) return null;

  return (
    <>
      {!compact && (
        <div className="preview-pane-wrap" style={{ width: resize.size }}>
          {showResizeHandle && (
            <ResizeHandle
              axis="horizontal"
              edge="start"
              label="Resize preview panel"
              onPointerDown={resize.onPointerDown}
            />
          )}
          {desktopPreview}
        </div>
      )}
      {compact && compactPreview}
    </>
  );
}

export function MediaHostBody({ className = 'library-body', grid, preview }: MediaHostBodyProps) {
  return (
    <div className={className}>
      {grid}
      <MediaHostPreviewPanel {...preview} />
    </div>
  );
}

export function MediaHostPreviewEmpty({
  onClose,
  message = 'Select a photo to preview',
}: {
  onClose: () => void;
  message?: string;
}) {
  return (
    <aside className="preview-pane preview-pane-empty">
      <div className="preview-header">
        <span className="preview-filename">Preview</span>
        <button type="button" className="icon-button" title="Close preview" onClick={onClose}>
          ✕
        </button>
      </div>
      <p className="preview-empty-message">{message}</p>
    </aside>
  );
}
