import { useCallback } from 'react';
import type { ManagedLocation } from '../shared/types';
import { locationDisplayName } from '../format';
import Dialog, { DialogFooter } from './ui/Dialog';

interface Props {
  location: ManagedLocation;
  nestedBackups?: ManagedLocation[];
  onConfirm: (locationId: string, purgeArtifacts: boolean) => Promise<void>;
  onClose: () => void;
}

export default function RemoveLocationDialog({
  location,
  nestedBackups = [],
  onConfirm,
  onClose,
}: Props) {
  const submit = useCallback(
    (purgeArtifacts: boolean) => {
      onClose();
      void onConfirm(location.id, purgeArtifacts);
    },
    [location.id, onConfirm, onClose],
  );

  const label = locationDisplayName(location);

  return (
    <Dialog open onClose={onClose} title="Remove source?">
      <p>
        Remove <strong>{label}</strong> from Media Manager? Your files on disk are not deleted.
      </p>
      {nestedBackups.length > 0 && (
        <p>
          This will also remove {nestedBackups.length} nested backup
          {nestedBackups.length === 1 ? '' : 's'} found inside this folder:{' '}
          {nestedBackups.map((backup) => locationDisplayName(backup)).join(', ')}.
        </p>
      )}
      <p>
        Media Manager may have cached thumbnails, face detections, edits, captions, and other
        derived data for this source. Do you want to keep that data?
      </p>
      <DialogFooter>
        <button type="button" className="button-secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="button-secondary" onClick={() => submit(false)}>
          Keep caches
        </button>
        <button type="button" className="button-primary" onClick={() => submit(true)}>
          Remove everything
        </button>
      </DialogFooter>
    </Dialog>
  );
}
