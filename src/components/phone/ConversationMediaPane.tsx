import type { ManagedLocation } from '../../shared/types';
import PhoneMediaPane from './PhoneMediaPane';
import type { CameraRollMediaActions } from './CameraRollPane';

interface Props {
  location: ManagedLocation;
  photoIds: string[];
  loadingPhotoIds?: boolean;
  error?: string | null;
  actions: CameraRollMediaActions;
}

export default function ConversationMediaPane({
  location,
  photoIds,
  loadingPhotoIds = false,
  error,
  actions,
}: Props) {
  const { locations, ...handlers } = actions;

  return (
    <PhoneMediaPane
      className="phone-conversation-media"
      locationId={location.id}
      locations={locations}
      handlers={handlers}
      photoIds={photoIds}
      loadingPhotoIds={loadingPhotoIds}
      error={error}
      ariaLabel="Conversation media controls"
      showKindFilter
      enableAiAnalyze
      enablePreviewSendToFolder
      previewEmptyMessage="Select media to preview"
      renderCountLabel={({ total, isLoading, loadingPhotoIds: loadingIds }) => {
        const suffix = loadingIds ? '+' : '';
        const noun = total === 1 ? 'item' : 'items';
        if (isLoading) return 'Loading media…';
        return `${total.toLocaleString()} ${noun}${suffix}`;
      }}
      renderEmptyBody={({ total, isLoading, photoIds: ids, loadingPhotoIds: loadingIds }) => {
        if (isLoading) {
          return <div className="phone-empty">Loading media…</div>;
        }
        if (ids.length === 0) {
          return (
            <div className="empty-state empty-state-filtered">
              <h2>No media in this conversation</h2>
              <p>Attachments without a linked library entry are not shown here.</p>
            </div>
          );
        }
        if (total === 0) {
          return (
            <div className="empty-state empty-state-filtered">
              <h2>No matching media</h2>
              <p>Nothing matches the current filters.</p>
            </div>
          );
        }
        return null;
      }}
    />
  );
}
