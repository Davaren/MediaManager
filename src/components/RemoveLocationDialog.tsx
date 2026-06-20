import { useCallback } from 'react';
import type { ManagedLocation } from '../shared/types';
import { locationDisplayName } from '../format';
import { useAsyncAction } from '../hooks/useAsyncAction';
import Dialog from './ui/Dialog';

interface Props {
  location: ManagedLocation;
  nestedBackups?: ManagedLocation[];
  onConfirm: (purgeArtifacts: boolean) => Promise<void>;
  onClose: () => void;
}

export default function RemoveLocationDialog({ location, nestedBackups = [], onConfirm, onClose }: Props) {
  const { loading: busy, error, run: submit } = useAsyncAction(
    useCallback(
      async (purgeArtifacts: boolean) => {
        await onConfirm(purgeArtifacts);
        onClose();
      },
      [onConfirm, onClose],
    ),
  );

  const label = locationDisplayName(location);

  const handleClose = () => {
    if (!busy) onClose();
  };

  return (
    <Dialog open onClose={handleClose} title="Remove source?">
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
      {error && <p className="send-to-folder-error">{error}</p>}
      <div className="editor-dialog-actions">
        <button type="button" className="button-secondary" disabled={busy} onClick={handleClose}>
          Cancel
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={busy}
          onClick={() => void submit(false)}
        >
          Keep caches
        </button>
        <button
          type="button"
          className="button-primary"
          disabled={busy}
          onClick={() => void submit(true)}
        >
          {busy ? 'Removing…' : 'Remove everything'}
        </button>
      </div>
    </Dialog>
  );
}
