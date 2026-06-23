import { useState } from 'react';
import Dialog, { DialogFooter } from './ui/Dialog';

interface Props {
  open: boolean;
  onClose: () => void;
  onAdd: (path: string) => void;
}

export default function AddLocationDialog({ open, onClose, onAdd }: Props) {
  const [path, setPath] = useState('');

  return (
    <Dialog open={open} onClose={onClose} title="Add managed folder">
      <p className="dialog-subtitle">
        In browser mode, folders are indexed on the server machine. Enter an absolute path the server
        can read.
      </p>
      <label className="add-location-field">
        <span>Folder path</span>
        <input
          type="text"
          value={path}
          onChange={(e) => setPath(e.target.value)}
          placeholder="Absolute path on the server"
        />
      </label>
      <DialogFooter>
        <button type="button" className="button-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="button-primary"
          disabled={!path.trim()}
          onClick={() => {
            onAdd(path.trim());
            setPath('');
            onClose();
          }}
        >
          Add folder
        </button>
      </DialogFooter>
    </Dialog>
  );
}
