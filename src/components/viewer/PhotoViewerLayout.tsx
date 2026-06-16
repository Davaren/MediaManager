import type { ReactNode } from 'react';
import type { PhotoSummary } from '../shared/types';
import {
  PhotoViewerShellActionBar,
  PhotoViewerShellFaceOverlay,
  PhotoViewerShellInfoPanel,
  PhotoViewerShellStageTools,
  type PhotoViewerShellState,
} from './PhotoViewerShell';

interface Props {
  surface: 'preview' | 'lightbox';
  shell: PhotoViewerShellState;
  photo: PhotoSummary;
  similarLoading?: boolean;
  detailsExpanded: boolean;
  detailsTab: import('../shared/layoutPrefs').PreviewDetailsTab;
  onDetailsTabChange: (tab: import('../shared/layoutPrefs').PreviewDetailsTab) => void;
  onToggleDetails: () => void;
  stageClassName: string;
  stageColumnClassName?: string;
  children?: ReactNode;
}

export default function PhotoViewerLayout({
  surface,
  shell,
  photo,
  similarLoading,
  detailsExpanded,
  detailsTab,
  onDetailsTabChange,
  onToggleDetails,
  stageClassName,
  stageColumnClassName = '',
  children,
}: Props) {
  const actionSurface = surface === 'preview' ? 'preview-compact' : 'lightbox';

  return (
    <>
      <div className={stageColumnClassName}>
        <div
          className={stageClassName}
          {...shell.zoomPanHandlers}
          style={shell.zoomPanEnabled ? { cursor: shell.stageCursor } : undefined}
        >
          <PhotoViewerShellStageTools shell={shell} />
          <PhotoViewerShellFaceOverlay shell={shell} photoId={photo.id} />
          {children}
        </div>
      </div>
      <PhotoViewerShellActionBar shell={shell} surface={actionSurface} similarLoading={similarLoading} />
      {detailsExpanded && (
        <PhotoViewerShellInfoPanel
          shell={shell}
          photo={photo}
          tab={detailsTab}
          onTabChange={onDetailsTabChange}
          onClose={onToggleDetails}
        />
      )}
    </>
  );
}
