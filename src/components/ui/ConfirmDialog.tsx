import { useState } from 'react';
import Dialog, { DialogFooter } from './Dialog';

interface Props {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive,
  onConfirm,
  onCancel,
}: Props) {
  const [busy, setBusy] = useState(false);

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onCancel} title={title} panelClassName="confirm-dialog">
      <p className="confirm-dialog-message">{message}</p>
      <DialogFooter>
        <button type="button" className="button-secondary" disabled={busy} onClick={onCancel}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className={destructive ? 'button-danger' : 'button-primary'}
          disabled={busy}
          onClick={() => void handleConfirm()}
        >
          {busy ? 'Working…' : confirmLabel}
        </button>
      </DialogFooter>
    </Dialog>
  );
}
