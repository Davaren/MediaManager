import type { PhotoRecord } from '../../../shared/types';
import type { ViewportLayout } from '../../../platform/breakpoints';
import { useEditorSession } from './useEditorSession';
import DesktopEditorLayout from './DesktopEditorLayout';
import MobileEditorLayout from './MobileEditorLayout';

interface Props {
  photo: PhotoRecord;
  layout: ViewportLayout;
  touchPrimary: boolean;
  onClose: () => void;
  onSaved: () => void;
}

function isMobileLayout(layout: ViewportLayout, touchPrimary: boolean): boolean {
  return layout !== 'desktop' || touchPrimary;
}

export default function EditorShell({ photo, layout, touchPrimary, onClose, onSaved }: Props) {
  const session = useEditorSession({ photo, touchPrimary, onSaved, onClose });
  const mobile = isMobileLayout(layout, touchPrimary);

  if (session.loading) {
    return (
      <div className={`editor-overlay${mobile ? ' editor-overlay--mobile' : ''}`}>
        <div className="editor-loading">Loading editor…</div>
      </div>
    );
  }

  if (session.error || !session.docLoaded || !session.doc) {
    return (
      <div className={`editor-overlay${mobile ? ' editor-overlay--mobile' : ''}`}>
        <div className="editor-loading">
          {session.error ? `Failed to open: ${session.error}` : 'Failed to open image'}
        </div>
        <button type="button" className="button-secondary" onClick={onClose}>
          Close
        </button>
      </div>
    );
  }

  return (
    <div className={`editor-overlay${mobile ? ' editor-overlay--mobile' : ''}`}>
      {mobile ? (
        <MobileEditorLayout session={session} onSaved={onSaved} />
      ) : (
        <DesktopEditorLayout session={session} onSaved={onSaved} />
      )}
    </div>
  );
}
