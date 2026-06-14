import { useRef, useState } from 'react';
import {
  type LibraryViewMode,
  VIEW_MODE_OPTIONS,
} from '../shared/viewMode';
import { Menu, MenuItem } from './ui/Menu';

interface Props {
  value: LibraryViewMode;
  onChange: (mode: LibraryViewMode) => void;
  /** When true, omit outer border styling (for use inside toolbar-group). */
  nested?: boolean;
}

function ViewIcon({ mode }: { mode: LibraryViewMode }) {
  switch (mode) {
    case 'extra-large':
      return (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="1" y="1" width="6" height="6" rx="1" fill="currentColor" />
          <rect x="9" y="1" width="6" height="6" rx="1" fill="currentColor" opacity="0.35" />
          <rect x="1" y="9" width="6" height="6" rx="1" fill="currentColor" opacity="0.35" />
        </svg>
      );
    case 'large':
      return (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="1" y="1" width="5" height="5" rx="1" fill="currentColor" />
          <rect x="8" y="1" width="5" height="5" rx="1" fill="currentColor" />
          <rect x="1" y="8" width="5" height="5" rx="1" fill="currentColor" />
          <rect x="8" y="8" width="5" height="5" rx="1" fill="currentColor" opacity="0.35" />
        </svg>
      );
    case 'medium':
      return (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="1" y="1" width="3.5" height="3.5" rx="0.5" fill="currentColor" />
          <rect x="6" y="1" width="3.5" height="3.5" rx="0.5" fill="currentColor" />
          <rect x="11" y="1" width="3.5" height="3.5" rx="0.5" fill="currentColor" />
          <rect x="1" y="6" width="3.5" height="3.5" rx="0.5" fill="currentColor" />
          <rect x="6" y="6" width="3.5" height="3.5" rx="0.5" fill="currentColor" />
        </svg>
      );
    case 'small':
      return (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          {[0, 1, 2, 3].map((row) =>
            [0, 1, 2, 3].map((col) => (
              <rect
                key={`${row}-${col}`}
                x={1 + col * 3.75}
                y={1 + row * 3.75}
                width="2.5"
                height="2.5"
                rx="0.5"
                fill="currentColor"
                opacity={row > 1 && col > 1 ? 0.35 : 1}
              />
            )),
          )}
        </svg>
      );
    case 'list':
      return (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="1" y="2" width="3" height="3" rx="0.5" fill="currentColor" />
          <rect x="5" y="3" width="10" height="1.5" rx="0.5" fill="currentColor" />
          <rect x="1" y="7" width="3" height="3" rx="0.5" fill="currentColor" />
          <rect x="5" y="8" width="10" height="1.5" rx="0.5" fill="currentColor" />
          <rect x="1" y="12" width="3" height="3" rx="0.5" fill="currentColor" />
          <rect x="5" y="13" width="10" height="1.5" rx="0.5" fill="currentColor" />
        </svg>
      );
    case 'details':
      return (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="1" y="1" width="14" height="3" rx="0.5" fill="currentColor" opacity="0.5" />
          <rect x="1" y="6" width="14" height="1.5" rx="0.5" fill="currentColor" />
          <rect x="1" y="9" width="14" height="1.5" rx="0.5" fill="currentColor" />
          <rect x="1" y="12" width="14" height="1.5" rx="0.5" fill="currentColor" />
        </svg>
      );
    case 'tiles':
      return (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="1" y="1" width="6" height="5" rx="0.5" fill="currentColor" />
          <rect x="1" y="7" width="6" height="1.5" rx="0.5" fill="currentColor" opacity="0.6" />
          <rect x="9" y="1" width="6" height="5" rx="0.5" fill="currentColor" />
          <rect x="9" y="7" width="6" height="1.5" rx="0.5" fill="currentColor" opacity="0.6" />
        </svg>
      );
  }
}

export default function ViewModeSelector({ value, onChange, nested }: Props) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const active = VIEW_MODE_OPTIONS.find((o) => o.id === value) ?? VIEW_MODE_OPTIONS[1];

  return (
    <div className={`view-mode-selector${nested ? ' view-mode-selector--nested' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className="view-mode-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="View layout"
        onClick={() => setOpen((v) => !v)}
      >
        <ViewIcon mode={value} />
        <span className="view-mode-trigger-label">{active.shortLabel}</span>
        <span className="view-mode-chevron" aria-hidden="true">
          ▾
        </span>
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        variant="radio"
        anchor={{ mode: 'anchored', triggerRef, align: 'left' }}
        dismissOnScroll={false}
      >
        {VIEW_MODE_OPTIONS.map((option) => (
          <MenuItem
            key={option.id}
            role="menuitemradio"
            checked={value === option.id}
            active={value === option.id}
            icon={<ViewIcon mode={option.id} />}
            onSelect={() => {
              onChange(option.id);
              setOpen(false);
            }}
          >
            {option.label}
          </MenuItem>
        ))}
      </Menu>
    </div>
  );
}
