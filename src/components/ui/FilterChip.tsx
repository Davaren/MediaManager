import type { ReactNode } from 'react';

export type FilterChipVariant = 'default' | 'toggle' | 'clear';

interface FilterChipProps {
  onClick: () => void;
  variant?: FilterChipVariant;
  className?: string;
  'aria-label'?: string;
  children: ReactNode;
}

/** Rounded, removable filter pill shared across the library and search surfaces. */
export function FilterChip({
  onClick,
  variant = 'default',
  className,
  'aria-label': ariaLabel,
  children,
}: FilterChipProps) {
  return (
    <button
      type="button"
      className={['filter-chip', variant !== 'default' ? `filter-chip--${variant}` : undefined, className]
        .filter(Boolean)
        .join(' ')}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

interface FilterChipRowProps {
  className?: string;
  children: ReactNode;
}

/** Wrapping container for a set of `FilterChip`s. */
export function FilterChipRow({ className, children }: FilterChipRowProps) {
  return <div className={['filter-chips', className].filter(Boolean).join(' ')}>{children}</div>;
}
