import type { ManagedLocation, PhoneMessageLink, PhotoSummary } from '../../shared/types';
import PhoneMediaPane, { type PhoneMediaPaneHandlers } from './PhoneMediaPane';

export interface CameraRollMediaActions extends PhoneMediaPaneHandlers {
  locations: ManagedLocation[];
}

interface Props {
  location: ManagedLocation;
  actions: CameraRollMediaActions;
}

export default function CameraRollPane({ location, actions }: Props) {
  const { locations, ...handlers } = actions;

  return (
    <PhoneMediaPane
      className="phone-pane phone-camera-roll"
      locationId={location.id}
      locations={locations}
      handlers={handlers}
      backupSource="camera"
      ariaLabel="Camera roll controls"
      showKindFilter
      enableAiAnalyze
      enablePreviewSendToFolder
      previewEmptyMessage="Select a photo to preview"
      renderCountLabel={({ total }) =>
        `${total.toLocaleString()} photo${total === 1 ? '' : 's'}`
      }
      renderEmptyBody={({ total }) =>
        total === 0 ? (
          <div className="empty-state empty-state-filtered">
            <h2>No matching media</h2>
            <p>Nothing matches the current filters.</p>
          </div>
        ) : null
      }
    />
  );
}
