import type { ReactNode } from 'react';

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  'aria-label'?: string;
}

export default function PhoneSearchField({
  value,
  onChange,
  placeholder = 'Search…',
  'aria-label': ariaLabel = 'Search',
}: Props) {
  return (
    <input
      type="search"
      className="phone-search-field"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={ariaLabel}
    />
  );
}

export function PhonePaneMeta({ children }: { children: ReactNode }) {
  return <span className="phone-pane-meta">{children}</span>;
}
