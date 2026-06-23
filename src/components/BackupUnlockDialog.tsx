import { useCallback, useState } from 'react';
import { useAsyncAction } from '../hooks/useAsyncAction';
import Dialog, { DialogFooter } from './ui/Dialog';

interface Props {
  label?: string;
  defaultRemember?: boolean;
  onUnlock: (password: string, rememberPassword: boolean) => Promise<void>;
  onClose: () => void;
}

export default function BackupUnlockDialog({ label, defaultRemember = true, onUnlock, onClose }: Props) {
  const [password, setPassword] = useState('');
  const [rememberPassword, setRememberPassword] = useState(defaultRemember);

  const { loading: busy, error, run: submit } = useAsyncAction(
    useCallback(async () => {
      if (!password) {
        throw new Error('Enter the backup password.');
      }
      await onUnlock(password, rememberPassword);
      onClose();
    }, [password, rememberPassword, onUnlock, onClose]),
  );

  return (
    <Dialog open onClose={onClose} title="Unlock phone backup">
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
      <DialogFooter>
        <button type="button" className="button-secondary" disabled={busy} onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="button-primary" disabled={busy} onClick={() => void submit()}>
          {busy ? 'Unlocking…' : 'Unlock'}
        </button>
      </DialogFooter>
    </Dialog>
  );
}
