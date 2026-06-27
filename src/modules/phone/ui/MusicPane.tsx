import type { ManagedLocation } from '../../../shared/types';
import PhoneMediaPane from './PhoneMediaPane';
import type { CameraRollMediaActions } from './CameraRollPane';

interface Props {
  location: ManagedLocation;
  actions: CameraRollMediaActions;
}

export default function MusicPane({ location, actions }: Props) {
  const { locations, ...handlers } = actions;

  return (
    <PhoneMediaPane
      className="phone-pane phone-music"
      locationId={location.id}
      locations={locations}
      handlers={handlers}
      backupSource="music"
      kind="audio"
      ariaLabel="Music controls"
      previewEmptyMessage="Select a track to preview"
      renderCountLabel={({ total }) =>
        `${total.toLocaleString()} track${total === 1 ? '' : 's'}`
      }
      renderEmptyBody={({ total }) =>
        total === 0 ? (
          <div className="empty-state empty-state-filtered">
            <h2>No music found</h2>
            <p>Rescan the backup to index music from the device library.</p>
          </div>
        ) : null
      }
    />
  );
}
