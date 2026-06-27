import { useCallback, useState } from 'react';
import { api } from '../../../api';
import { formatDate } from '../../../format';
import type { ManagedLocation, PhoneNote } from '../../../shared/types';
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

export default function NotesPane({
  location,
  shellDrillIn = false,
  selectedId,
  unavailableReason,
  onSelectItem,
}: Props) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [localSelected, setLocalSelected] = useState<PhoneNote | null>(null);

  const load = useCallback(
    () => api.getPhoneNotes(location.id, debouncedSearch || undefined),
    [location.id, debouncedSearch],
  );
  const { items: notes, loading, error } = usePhonePaneLoad(load);

  const selected =
    shellDrillIn && selectedId
      ? notes.find((n) => n.id === selectedId) ?? localSelected
      : localSelected;

  const handleSelect = (note: PhoneNote) => {
    if (shellDrillIn && onSelectItem) {
      onSelectItem(note.id, note.title);
    } else {
      setLocalSelected(note);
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
          placeholder="Search notes…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search notes"
        />
        {!loading && !error && notes.length > 0 && (
          <span className="phone-list-meta">{notes.length.toLocaleString()} notes</span>
        )}
      </div>
      <PhoneMasterDetail
        detailOpen={!!selected}
        shellDrillIn={shellDrillIn}
        onBack={() => setLocalSelected(null)}
        list={
          <>
            {loading && <div className="phone-empty">Loading notes…</div>}
            {error && <div className="phone-error">{error}</div>}
            {!loading && !error && notes.length === 0 && (
              <div className="phone-empty">No notes found.</div>
            )}
            {notes.map((n) => (
              <button
                key={n.id}
                type="button"
                className={`phone-list-item${selected?.id === n.id ? ' active' : ''}`}
                onClick={() => handleSelect(n)}
              >
                <div className="phone-list-title">{n.title}</div>
                {n.modifiedMs && <div className="phone-list-meta">{formatDate(n.modifiedMs)}</div>}
              </button>
            ))}
          </>
        }
        detail={
          selected ? (
            <>
              <h3>{selected.title}</h3>
              {selected.modifiedMs && <p className="phone-list-meta">{formatDate(selected.modifiedMs)}</p>}
              <pre className="phone-note-body">{selected.body ?? '(No content)'}</pre>
            </>
          ) : (
            <div className="phone-empty">Select a note</div>
          )
        }
      />
    </div>
  );
}
