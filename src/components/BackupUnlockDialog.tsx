import { useState } from 'react';

interface Props {
  label?: string;
  defaultRemember?: boolean;
  onUnlock: (password: string, rememberPassword: boolean) => Promise<void>;
  onClose: () => void;
}

export default function BackupUnlockDialog({ label, defaultRemember = true, onUnlock, onClose }: Props) {
  const [password, setPassword] = useState('');
  const [rememberPassword, setRememberPassword] = useState(defaultRemember);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!password) {
      setError('Enter the backup password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onUnlock(password, rememberPassword);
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
        className="editor-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="backup-unlock-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="backup-unlock-title">Unlock phone backup</h3>
        <p>
          {label
            ? `${label} is encrypted. Enter the password you used when creating this backup.`
            : 'This backup is encrypted. Enter the password you used when creating it.'}
        </p>
        <label className="send-to-folder-field">
          <span>Password</span>
          <input
            type="password"
            value={password}
            autoFocus
            disabled={busy}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
              if (e.key === 'Escape') onClose();
            }}
          />
        </label>
        <label className="wizard-check">
          <input
            type="checkbox"
            checked={rememberPassword}
            disabled={busy}
            onChange={(e) => setRememberPassword(e.target.checked)}
          />
          Remember password on this device
        </label>
        {error && <p className="send-to-folder-error">{error}</p>}
        <div className="editor-dialog-actions">
          <button type="button" className="button-secondary" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="button-primary" disabled={busy} onClick={() => void submit()}>
            {busy ? 'Unlocking…' : 'Unlock'}
          </button>
        </div>
      </div>
    </div>
  );
}
