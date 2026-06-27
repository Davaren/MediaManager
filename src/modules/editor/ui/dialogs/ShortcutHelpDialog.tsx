import Dialog from '../../../../components/ui/Dialog';

const SHORTCUTS = [
  { keys: 'Ctrl+Z / Ctrl+Y', action: 'Undo / Redo' },
  { keys: 'Ctrl+S', action: 'Save' },
  { keys: 'Ctrl+Shift+S', action: 'Save As / Export' },
  { keys: 'Ctrl+N', action: 'New document' },
  { keys: 'Ctrl+O', action: 'Open file' },
  { keys: 'B', action: 'Brush' },
  { keys: 'E', action: 'Eraser' },
  { keys: 'S', action: 'Rectangle select' },
  { keys: 'M', action: 'Move' },
  { keys: 'C', action: 'Crop' },
  { keys: "'", action: 'Toggle grid' },
  { keys: 'Shift+R', action: 'Toggle rulers' },
  { keys: '[ / ]', action: 'Brush size' },
  { keys: 'Esc', action: 'Close editor' },
  { keys: 'Alt+click', action: 'Set clone source' },
];

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function ShortcutHelpDialog({ open, onClose }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title="Keyboard Shortcuts" className="editor-dialog-root" panelClassName="editor-dialog-panel">
      <ul className="editor-shortcuts-list">
        {SHORTCUTS.map((s) => (
          <li key={s.keys}>
            <kbd>{s.keys}</kbd>
            <span>{s.action}</span>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
