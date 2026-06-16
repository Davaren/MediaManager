import PreviewPane from './PreviewPane';
import type { PhotoSummary } from '../shared/types';
import type { PreviewPaneHandlers } from './PreviewPane';

interface Props {
  photo: PhotoSummary;
  index: number;
  total: number;
  photoIds: string[];
  similarLoading?: boolean;
  similarDistance?: number;
  highlightFaceIds?: string[];
  handlers: PreviewPaneHandlers;
}

export default function PreviewSheet({
  photo,
  index,
  total,
  photoIds,
  similarLoading,
  similarDistance,
  highlightFaceIds,
  handlers,
}: Props) {
  return (
    <div className="preview-sheet" role="dialog" aria-modal="true" aria-label="Photo preview">
      <button
        type="button"
        className="preview-sheet-backdrop"
        aria-label="Close preview"
        onClick={handlers.onClose}
      />
      <div className="preview-sheet-panel">
        <PreviewPane
          photo={photo}
          index={index}
          total={total}
          photoIds={photoIds}
          similarLoading={similarLoading}
          similarDistance={similarDistance}
          highlightFaceIds={highlightFaceIds}
          handlers={handlers}
        />
      </div>
    </div>
  );
}
