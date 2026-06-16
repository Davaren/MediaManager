import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import { formatDate } from '../../format';
import type { ManagedLocation, PhoneNote } from '../../shared/types';
import { usePhonePaneLoad } from '../../hooks/usePhonePaneLoad';
import PhoneMasterDetail from './PhoneMasterDetail';

interface Props {
  location: ManagedLocation;
  shellDrillIn?: boolean;
  selectedId?: string;
  onSelectItem?: (itemId: string, title: string) => void;
}

export default function NotesPane({
  location,
  shellDrillIn = false,
  selectedId,
  onSelectItem,
}: Props) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [localSelected, setLocalSelected] = useState<PhoneNote | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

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
