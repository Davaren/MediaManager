import { useCallback, useState } from 'react';
import { api } from '../../api';
import { formatDate } from '../../format';
import type { ManagedLocation, PhoneNote } from '../../shared/types';
import { usePhonePaneLoad } from '../../hooks/usePhonePaneLoad';

interface Props {
  location: ManagedLocation;
}

export default function NotesPane({ location }: Props) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<PhoneNote | null>(null);

  const load = useCallback(
    () => api.getPhoneNotes(location.id, search || undefined),
    [location.id, search],
  );
  const { items: notes, loading, error } = usePhonePaneLoad(load);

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
      <div className="phone-split">
        <div className="phone-list">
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
              onClick={() => setSelected(n)}
            >
              <div className="phone-list-title">{n.title}</div>
              {n.modifiedMs && <div className="phone-list-meta">{formatDate(n.modifiedMs)}</div>}
            </button>
          ))}
        </div>
        <div className="phone-detail">
          {selected ? (
            <>
              <h3>{selected.title}</h3>
              {selected.modifiedMs && <p className="phone-list-meta">{formatDate(selected.modifiedMs)}</p>}
              <pre className="phone-note-body">{selected.body ?? '(No content)'}</pre>
            </>
          ) : (
            <div className="phone-empty">Select a note</div>
          )}
        </div>
      </div>
    </div>
  );
}
