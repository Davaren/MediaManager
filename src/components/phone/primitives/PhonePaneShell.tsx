import type { ReactNode } from 'react';
import PhoneSearchField, { PhonePaneMeta } from './PhoneSearchField';

interface Props {
  search?: {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    ariaLabel?: string;
  };
  meta?: ReactNode;
  toolbarStart?: ReactNode;
  loading?: boolean;
  error?: string | null;
  empty?: ReactNode;
  unavailableReason?: string;
  children?: ReactNode;
}

export default function PhonePaneShell({
  search,
  meta,
  toolbarStart,
  loading,
  error,
  empty,
  unavailableReason,
  children,
}: Props) {
  if (unavailableReason) {
    return (
      <div className="phone-pane">
        <div className="phone-empty">{unavailableReason}</div>
      </div>
    );
  }

  return (
    <div className="phone-pane">
      {(search || meta || toolbarStart) && (
        <div className="phone-pane-toolbar">
          {toolbarStart}
          {search ? (
            <PhoneSearchField
              value={search.value}
              onChange={search.onChange}
              placeholder={search.placeholder}
              aria-label={search.ariaLabel}
            />
          ) : null}
          {meta ? <PhonePaneMeta>{meta}</PhonePaneMeta> : null}
        </div>
      )}
      {loading ? <div className="phone-pane-loading">Loading…</div> : null}
      {error ? <div className="phone-error">{error}</div> : null}
      {!loading && !error && empty ? <div className="phone-empty">{empty}</div> : null}
      {!loading && !error && !empty ? children : null}
    </div>
  );
}
