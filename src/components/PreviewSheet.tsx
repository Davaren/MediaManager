import PreviewPane, { type PreviewPaneHandlers, type PreviewContextMenuScope } from './PreviewPane';
import type { PersonViewerContext } from './PersonPhotoViewerContextMenu';
import type { PhotoSummary } from '../shared/types';

interface Props {
  photo: PhotoSummary;
  index: number;
  total: number;
  photoIds: string[];
  similarLoading?: boolean;
  similarDistance?: number;
  highlightFaceIds?: string[];
  handlers: PreviewPaneHandlers;
  personViewerContext?: PersonViewerContext;
  contextMenuScope?: PreviewContextMenuScope;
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
  personViewerContext,
  contextMenuScope,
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
          personViewerContext={personViewerContext}
          contextMenuScope={contextMenuScope}
        />
      </div>
    </div>
  );
}
