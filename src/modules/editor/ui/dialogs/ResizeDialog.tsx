import { useState } from 'react';
import Dialog from '../../../../components/ui/Dialog';

export type ResizeMode = 'image' | 'canvas';

interface Props {
  open: boolean;
  mode: ResizeMode;
  width: number;
  height: number;
  onClose: () => void;
  onApply: (width: number, height: number) => void;
}

export default function ResizeDialog({ open, mode, width: initialW, height: initialH, onClose, onApply }: Props) {
  const [width, setWidth] = useState(initialW);
  const [height, setHeight] = useState(initialH);
  const [lockAspect, setLockAspect] = useState(true);
  const aspect = initialW / initialH;

  const setW = (w: number) => {
    setWidth(w);
    if (lockAspect) setHeight(Math.round(w / aspect));
  };

  const setH = (h: number) => {
    setHeight(h);
    if (lockAspect) setWidth(Math.round(h * aspect));
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={mode === 'image' ? 'Resize Image' : 'Canvas Size'}
      className="editor-dialog-root"
      panelClassName="editor-dialog-panel"
    >
      <div className="editor-dialog-form">
        <label>
          Width
          <input type="number" min={1} max={16384} value={width} onChange={(e) => setW(Number(e.target.value))} />
        </label>
        <label>
          Height
          <input type="number" min={1} max={16384} value={height} onChange={(e) => setH(Number(e.target.value))} />
        </label>
        <label className="editor-dialog-checkbox">
          <input type="checkbox" checked={lockAspect} onChange={(e) => setLockAspect(e.target.checked)} />
          Lock aspect ratio
        </label>
        <div className="editor-dialog-actions">
          <button type="button" className="button-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="button-primary"
            onClick={() => {
              onApply(width, height);
              onClose();
            }}
          >
            Apply
          </button>
        </div>
      </div>
    </Dialog>
  );
}
