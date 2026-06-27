import { Suspense, lazy, useRef } from 'react';
import { useModalFocusTrap } from '../../../hooks/useModalFocusTrap';
import { formatAssistantContextLabel } from '../../../shared/assistantContext';
import type { AssistantChatResponse, AssistantScreenContext, PhotosQueryOptions } from '../../../shared/types';
import ViewLoading from '../../../components/ViewLoading';

const LibraryAssistantPanel = lazy(() => import('./LibraryAssistantPanel'));

interface Props {
  open: boolean;
  onClose: () => void;
  onApplyFilters?: (
    filters: Partial<PhotosQueryOptions>,
    resultCount?: number,
    suggestedSimilar?: AssistantChatResponse['suggestedSimilar'],
  ) => void;
  onExportResults?: (
    response: Pick<AssistantChatResponse, 'suggestedFilters' | 'suggestedSimilar' | 'resultCount'>,
  ) => void;
  getAssistantContext?: () => AssistantScreenContext;
}

export default function LibraryAssistantDrawer({
  open,
  onClose,
  onApplyFilters,
  onExportResults,
  getAssistantContext,
}: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const contextLabel =
    open && getAssistantContext ? formatAssistantContextLabel(getAssistantContext()) : null;

  useModalFocusTrap({
    open,
    onClose,
    panelRef,
    trapTab: true,
    lockBodyScroll: true,
  });

  return (
    <div
      className={`assistant-drawer${open ? '' : ' assistant-drawer--hidden'}`}
      role="dialog"
      aria-modal={open}
      aria-label="Library Assistant"
      aria-hidden={!open}
    >
      <button
        type="button"
        className="assistant-drawer-backdrop"
        aria-label="Close"
        tabIndex={open ? 0 : -1}
        onClick={onClose}
      />
      <div className="assistant-drawer-panel" ref={panelRef} tabIndex={-1}>
        <div className="assistant-drawer-header">
          <div className="assistant-drawer-header-main">
            <h2>Library Assistant</h2>
            {contextLabel ? (
              <p className="assistant-drawer-context" title={contextLabel}>
                {contextLabel}
              </p>
            ) : null}
          </div>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <Suspense fallback={<ViewLoading />}>
          <LibraryAssistantPanel
            variant="drawer"
            onApplyFilters={onApplyFilters}
            onExportResults={onExportResults}
            getAssistantContext={getAssistantContext}
          />
        </Suspense>
      </div>
    </div>
  );
}
