import { useCallback, useState } from 'react';
import { api } from '../api';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { toErrorMessage } from '../lib/errors';
import PathPickerField from './ui/PathPickerField';
import Dialog, { DialogFooter } from './ui/Dialog';

interface Props {
  onClose: () => void;
  onAdded: (settings: import('../shared/types').Settings) => void;
}

export default function BackupAddDialog({ onClose, onAdded }: Props) {
  const [path, setPath] = useState('');
  const [browseError, setBrowseError] = useState<string | null>(null);

  const { loading: busy, error, run: submit, clearError } = useAsyncAction(
    useCallback(async () => {
      const trimmed = path.trim();
      if (!trimmed) {
        throw new Error('Enter or browse to a backup folder or .ab file.');
      }
      const settings = await api.addBackupLocation(trimmed);
      onAdded(settings);
      onClose();
    }, [path, onAdded, onClose]),
  );

  const browse = async () => {
    setBrowseError(null);
    clearError();
    try {
      const picked = await api.pickBackup();
      if (picked) setPath(picked);
    } catch (err) {
      setBrowseError(toErrorMessage(err));
    }
  };

  const displayError = browseError ?? error;

  return (
    <Dialog open onClose={onClose} title="Add phone backup" panelClassName="send-to-folder-dialog">
      <p>
        Choose an iPhone/iTunes backup folder (contains <code>Manifest.db</code> or legacy{' '}
        <code>Manifest.plist</code>) or an Android <code>.ab</code> file.
      </p>
      <PathPickerField
        label="Backup path"
        value={path}
        disabled={busy}
        placeholder="C:/Users/.../Backup/00008110-..."
        onChange={setPath}
        onEnter={() => void submit()}
        onBrowse={() => void browse()}
        browseDisabled={busy}
      />
      {displayError && <p className="send-to-folder-error">{displayError}</p>}
      <DialogFooter>
        <button type="button" className="button-secondary" disabled={busy} onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="button-primary" disabled={busy} onClick={() => void submit()}>
          {busy ? 'Adding…' : 'Add backup'}
        </button>
      </DialogFooter>
    </Dialog>
  );
}
