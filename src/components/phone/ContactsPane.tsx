import { useCallback, useState } from 'react';
import { api } from '../../api';
import type { ManagedLocation, PhoneContact } from '../../shared/types';
import VirtualList from '../ui/VirtualList';
import { usePhonePaneLoad } from '../../hooks/usePhonePaneLoad';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import PhoneMasterDetail from './PhoneMasterDetail';
import PhonePaneShell from './primitives/PhonePaneShell';
import PhoneListRow from './primitives/PhoneListRow';

interface Props {
  location: ManagedLocation;
  shellDrillIn?: boolean;
  selectedId?: string;
  unavailableReason?: string;
  onSelectItem?: (itemId: string, title: string) => void;
}

export default function ContactsPane({
  location,
  shellDrillIn = false,
  selectedId,
  unavailableReason,
  onSelectItem,
}: Props) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [localSelected, setLocalSelected] = useState<PhoneContact | null>(null);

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

  if (unavailableReason) {
    return <PhonePaneShell unavailableReason={unavailableReason} />;
  }

  return (
    <PhonePaneShell
      search={{
        value: search,
        onChange: setSearch,
        placeholder: 'Search contacts…',
        ariaLabel: 'Search contacts',
      }}
      meta={
        !loading && !error && contacts.length > 0
          ? `${contacts.length.toLocaleString()} contacts`
          : undefined
      }
    >
      <PhoneMasterDetail
        detailOpen={detailOpen}
        shellDrillIn={shellDrillIn}
        onBack={() => setLocalSelected(null)}
        list={
          <>
            {loading && <div className="phone-pane-loading">Loading contacts…</div>}
            {error && <div className="phone-error">{error}</div>}
            {!loading && !error && contacts.length === 0 && (
              <div className="phone-empty">No contacts found.</div>
            )}
            {!loading && !error && contacts.length > 0 && (
              <VirtualList
                className="phone-list"
                items={contacts}
                estimateSize={64}
                getKey={(c) => c.id}
                renderItem={(c) => (
                  <PhoneListRow
                    title={c.displayName}
                    preview={c.organization}
                    active={selected?.id === c.id}
                    onClick={() => handleSelect(c)}
                  />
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
    </PhonePaneShell>
  );
}
