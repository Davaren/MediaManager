import type { ReactNode } from 'react';
import type { PhotoSummary } from '../../shared/types';
import { PhotoViewerRating } from './PhotoMetaDetails';

interface Props {
  photo: PhotoSummary;
  similarDistance?: number;
  position?: ReactNode;
  actions?: ReactNode;
  useCaption?: boolean;
}

export default function PhotoViewerHeader({
  photo,
  similarDistance,
  position,
  actions,
  useCaption = true,
}: Props) {
  const title = useCaption ? (photo.metadata?.caption ?? photo.name) : photo.name;

  return (
    <div className="viewer-header">
      <div className="viewer-header-main">
        <span className="viewer-header-title" title={title}>
          {title}
          {photo.hasEdits && <span className="edited-badge">Edited</span>}
          {similarDistance !== undefined && (
            <span className="viewer-similar-badge">~{similarDistance.toFixed(3)}</span>
          )}
        </span>
        <PhotoViewerRating rating={photo.metadata?.rating} />
      </div>
      {position && <span className="viewer-header-position">{position}</span>}
      {actions && <div className="viewer-header-actions">{actions}</div>}
    </div>
  );
}
