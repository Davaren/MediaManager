import { useEffect, useState } from 'react';
import { api } from '../api';

interface Props {
  onClose: () => void;
  onAdded: (settings: import('../shared/types').Settings) => void;
}

export default function BackupAddDialog({ onClose, onAdded }: Props) {
  const [path, setPath] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const browse = async () => {
    setError(null);
    try {
      const picked = await api.pickBackup();
      if (picked) setPath(picked);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const submit = async () => {
    const trimmed = path.trim();
    if (!trimmed) {
      setError('Enter or browse to a backup folder or .ab file.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const settings = await api.addBackupLocation(trimmed);
      onAdded(settings);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="editor-dialog-backdrop" onClick={onClose}>
      <div
        className="editor-dialog send-to-folder-dialog"
        role="dialog"
        aria-labelledby="backup-add-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="backup-add-title">Add phone backup</h3>
        <p>
          Choose an iPhone/iTunes backup folder (contains <code>Manifest.db</code>) or an Android{' '}
          <code>.ab</code> file.
        </p>
        <label className="send-to-folder-field">
          <span>Backup path</span>
          <div className="send-to-folder-path-row">
            <input
              type="text"
              value={path}
              disabled={busy}
              placeholder="C:/Users/.../Backup/00008110-..."
              onChange={(e) => setPath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submit();
              }}
            />
            <button type="button" className="button-secondary" disabled={busy} onClick={() => void browse()}>
              Browse…
            </button>
          </div>
        </label>
        {error && <p className="send-to-folder-error">{error}</p>}
        <div className="editor-dialog-actions">
          <button type="button" className="button-secondary" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="button-primary" disabled={busy} onClick={() => void submit()}>
            {busy ? 'Adding…' : 'Add backup'}
          </button>
        </div>
      </div>
    </div>
  );
}
