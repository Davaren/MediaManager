import type { ReactNode } from 'react';

export interface TabListItem<T extends string> {
  value: T;
  label: ReactNode;
  /** Optional trailing content rendered after the label (e.g. a count badge). */
  trailing?: ReactNode;
}

interface Props<T extends string> {
  value: T;
  items: TabListItem<T>[];
  onChange: (value: T) => void;
  className?: string;
  'aria-label'?: string;
}

/**
 * Underlined tab strip shared by the AI hub and duplicate review screens.
 *
 * Emits neutral `app-tab*` classes alongside the legacy `dupe-tab*` aliases so
 * existing styles keep applying while callers migrate to the generic names.
 */
export default function TabList<T extends string>({
  value,
  items,
  onChange,
  className,
  'aria-label': ariaLabel,
}: Props<T>) {
  return (
    <div
      className={['app-tabs', 'dupe-tabs', className].filter(Boolean).join(' ')}
      role="tablist"
      aria-label={ariaLabel}
    >
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={value === item.value}
          className={`app-tab dupe-tab${value === item.value ? ' active' : ''}`}
          onClick={() => onChange(item.value)}
        >
          {item.label}
          {item.trailing}
        </button>
      ))}
    </div>
  );
}
