import { useState } from 'react';
import type { ManagedLocation } from '../shared/types';
import { locationDisplayName } from '../format';
import Dialog from './ui/Dialog';

interface Props {
  location: ManagedLocation;
  nestedBackups?: ManagedLocation[];
  onConfirm: (purgeArtifacts: boolean) => Promise<void>;
  onClose: () => void;
}

export default function RemoveLocationDialog({ location, nestedBackups = [], onConfirm, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = locationDisplayName(location);

  const handleClose = () => {
    if (!busy) onClose();
  };

  const submit = async (purgeArtifacts: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm(purgeArtifacts);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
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
