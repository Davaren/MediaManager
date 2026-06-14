import { useCallback, useState } from 'react';
import { api } from '../../api';
import { formatDate } from '../../format';
import type { ManagedLocation, PhoneEmail } from '../../shared/types';
import { usePhonePaneLoad } from '../../hooks/usePhonePaneLoad';

interface Props {
  location: ManagedLocation;
}

export default function MailPane({ location }: Props) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<PhoneEmail | null>(null);

  const load = useCallback(
    () => api.getPhoneMail(location.id, search || undefined),
    [location.id, search],
  );
  const { items: emails, loading, error } = usePhonePaneLoad(load);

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
      <div className="phone-split">
        <div className="phone-list">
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
              onClick={() => setSelected(m)}
            >
              <div className="phone-list-title">{m.subject}</div>
              {m.from && <div className="phone-list-preview">{m.from}</div>}
              {m.dateMs && <div className="phone-list-meta">{formatDate(m.dateMs)}</div>}
            </button>
          ))}
        </div>
        <div className="phone-detail">
          {selected ? (
            <>
              <h3>{selected.subject}</h3>
              {selected.from && <p>From: {selected.from}</p>}
              {selected.to && <p>To: {selected.to}</p>}
              {selected.dateMs && <p className="phone-list-meta">{formatDate(selected.dateMs)}</p>}
              <pre className="phone-note-body">{selected.preview ?? '(No preview)'}</pre>
            </>
          ) : (
            <div className="phone-empty">Select an email</div>
          )}
        </div>
      </div>
    </div>
  );
}
