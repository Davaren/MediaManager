import type { PointerEvent, ReactNode } from 'react';
export type { PhotoGridHostActions } from '../../shared/photoGridActions';

export interface MediaHostResize {
  size: number;
  onPointerDown: (e: PointerEvent) => void;
}

export interface MediaHostPreviewPanelProps {
  open: boolean;
  compact: boolean;
  resize: MediaHostResize;
  showResizeHandle?: boolean;
  onClose: () => void;
  /** Desktop preview content (PreviewPane or empty/loading state). */
  desktopPreview: ReactNode;
  /** Compact layout sheet (PreviewSheet), rendered when open && compact. */
  compactPreview?: ReactNode;
}

export interface MediaHostBodyProps {
  className?: string;
  grid: ReactNode;
  preview: MediaHostPreviewPanelProps;
}
