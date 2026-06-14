import type { ReactNode } from 'react';

interface ToolbarProps {
  'aria-label'?: string;
  className?: string;
  children: ReactNode;
}

export function Toolbar({ 'aria-label': ariaLabel, className, children }: ToolbarProps) {
  return (
    <div className={['toolbar', className].filter(Boolean).join(' ')} role="toolbar" aria-label={ariaLabel}>
      {children}
    </div>
  );
}

export function ToolbarStart({ children }: { children: ReactNode }) {
  return <div className="toolbar-start">{children}</div>;
}

export function ToolbarGroups({ children }: { children: ReactNode }) {
  return <div className="toolbar-groups">{children}</div>;
}

interface ToolbarGroupProps {
  label: string;
  children: ReactNode;
  className?: string;
}

export function ToolbarGroup({ label, children, className }: ToolbarGroupProps) {
  return (
    <div className={['toolbar-group', className].filter(Boolean).join(' ')} role="group" aria-label={label}>
      {children}
    </div>
  );
}

export function ToolbarSeparator() {
  return <div className="toolbar-separator" role="separator" aria-orientation="vertical" />;
}

interface ToolbarToggleButtonProps {
  pressed: boolean;
  onClick: () => void;
  title?: string;
  'aria-label'?: string;
  className?: string;
  children: ReactNode;
}

export function ToolbarToggleButton({
  pressed,
  onClick,
  title,
  'aria-label': ariaLabel,
  className,
  children,
}: ToolbarToggleButtonProps) {
  return (
    <button
      type="button"
      className={['toolbar-group-btn', pressed ? 'active' : '', className].filter(Boolean).join(' ')}
      title={title}
      aria-label={ariaLabel}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

interface ToolbarSelectProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  'aria-label': string;
  children: ReactNode;
}

export function ToolbarSelect<T extends string>({
  value,
  onChange,
  'aria-label': ariaLabel,
  children,
}: ToolbarSelectProps<T>) {
  return (
    <select
      value={value}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value as T)}
    >
      {children}
    </select>
  );
}
