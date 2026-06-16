import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import type { ManagedLocation, PhoneContact } from '../../shared/types';
import VirtualList from '../ui/VirtualList';
import { usePhonePaneLoad } from '../../hooks/usePhonePaneLoad';
import PhoneMasterDetail from './PhoneMasterDetail';

interface Props {
  location: ManagedLocation;
  shellDrillIn?: boolean;
  selectedId?: string;
  onSelectItem?: (itemId: string, title: string) => void;
}

export default function ContactsPane({
  location,
  shellDrillIn = false,
  selectedId,
  onSelectItem,
}: Props) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [localSelected, setLocalSelected] = useState<PhoneContact | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const load = useCallback(
    () => api.getPhoneContacts(location.id, debouncedSearch || undefined),
    [location.id, debouncedSearch],
  );
  const { items: contacts, loading, error } = usePhonePaneLoad(load);

  const selected =
    shellDrillIn && selectedId
      ? contacts.find((c) => c.id === selectedId) ?? localSelected
      : localSelected;

  const handleSelect = (contact: PhoneContact) => {
    if (shellDrillIn && onSelectItem) {
      onSelectItem(contact.id, contact.displayName);
    } else {
      setLocalSelected(contact);
    }
  };

  const detailOpen = !!selected;

  return (
    <div className="phone-pane">
      <div className="phone-pane-toolbar">
        <input
          type="search"
          placeholder="Search contacts…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search contacts"
        />
        {!loading && !error && contacts.length > 0 && (
          <span className="phone-list-meta">{contacts.length.toLocaleString()} contacts</span>
        )}
      </div>
      <PhoneMasterDetail
        detailOpen={detailOpen}
        shellDrillIn={shellDrillIn}
        onBack={() => setLocalSelected(null)}
        list={
          <>
            {loading && <div className="phone-empty">Loading contacts…</div>}
            {error && <div className="phone-error">{error}</div>}
            {!loading && !error && contacts.length === 0 && (
              <div className="phone-empty">No contacts found.</div>
            )}
            {!loading && !error && contacts.length > 0 && (
              <VirtualList
                className="phone-list"
                items={contacts}
                estimateSize={56}
                getKey={(c) => c.id}
                renderItem={(c) => (
                  <button
                    type="button"
                    className={`phone-list-item${selected?.id === c.id ? ' active' : ''}`}
                    onClick={() => handleSelect(c)}
                  >
                    <div className="phone-list-title">{c.displayName}</div>
                    {c.organization && <div className="phone-list-preview">{c.organization}</div>}
                  </button>
                )}
              />
            )}
          </>
        }
        detail={
          selected ? (
            <>
              <h3>{selected.displayName}</h3>
              {selected.organization && <p>{selected.organization}</p>}
              {selected.phones?.map((p) => (
                <div key={p} className="phone-detail-row">
                  📞 {p}
                </div>
              ))}
              {selected.emails?.map((e) => (
                <div key={e} className="phone-detail-row">
                  ✉ {e}
                </div>
              ))}
            </>
          ) : (
            <div className="phone-empty">Select a contact</div>
          )
        }
      />
    </div>
  );
}
