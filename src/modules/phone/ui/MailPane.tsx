import { useCallback, useState } from 'react';
import { api } from '../../../api';
import { formatDate } from '../../../format';
import type { ManagedLocation, PhoneEmail } from '../../../shared/types';
import { usePhonePaneLoad } from '../../../hooks/usePhonePaneLoad';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import PhoneMasterDetail from './PhoneMasterDetail';

interface Props {
  location: ManagedLocation;
  shellDrillIn?: boolean;
  selectedId?: string;
  unavailableReason?: string;
  onSelectItem?: (itemId: string, title: string) => void;
}

export default function MailPane({
  location,
  shellDrillIn = false,
  selectedId,
  unavailableReason,
  onSelectItem,
}: Props) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [localSelected, setLocalSelected] = useState<PhoneEmail | null>(null);

  const load = useCallback(
    () => api.getPhoneMail(location.id, debouncedSearch || undefined),
    [location.id, debouncedSearch],
  );
  const { items: emails, loading, error } = usePhonePaneLoad(load);

  const selected =
    shellDrillIn && selectedId
      ? emails.find((m) => m.id === selectedId) ?? localSelected
      : localSelected;

  const handleSelect = (email: PhoneEmail) => {
    if (shellDrillIn && onSelectItem) {
      onSelectItem(email.id, email.subject);
    } else {
      setLocalSelected(email);
    }
  };

  if (unavailableReason) {
    return (
      <div className="phone-pane">
        <div className="phone-empty">{unavailableReason}</div>
      </div>
    );
  }

  return (
    <div className="phone-pane">
      <div className="phone-pane-toolbar">
        <input
          type="search"
          placeholder="Search email…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search email"
        />
        {!loading && !error && emails.length > 0 && (
          <span className="phone-list-meta">{emails.length.toLocaleString()} messages</span>
        )}
      </div>
      <PhoneMasterDetail
        detailOpen={!!selected}
        shellDrillIn={shellDrillIn}
        onBack={() => setLocalSelected(null)}
        list={
          <>
            {loading && <div className="phone-empty">Loading email…</div>}
            {error && <div className="phone-error">{error}</div>}
            {!loading && !error && emails.length === 0 && (
              <div className="phone-empty">No email found.</div>
            )}
            {emails.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`phone-list-item${selected?.id === m.id ? ' active' : ''}`}
                onClick={() => handleSelect(m)}
              >
                <div className="phone-list-title">{m.subject}</div>
                {m.from && <div className="phone-list-preview">{m.from}</div>}
                {m.dateMs && <div className="phone-list-meta">{formatDate(m.dateMs)}</div>}
              </button>
            ))}
          </>
        }
        detail={
          selected ? (
            <>
              <h3>{selected.subject}</h3>
              {selected.from && <p>From: {selected.from}</p>}
              {selected.to && <p>To: {selected.to}</p>}
              {selected.dateMs && <p className="phone-list-meta">{formatDate(selected.dateMs)}</p>}
              <pre className="phone-note-body">{selected.preview ?? '(No preview)'}</pre>
            </>
          ) : (
            <div className="phone-empty">Select an email</div>
          )
        }
      />
    </div>
  );
}
