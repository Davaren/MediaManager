import { useEffect, useMemo, useState } from 'react';
import FaceThumb from './FaceThumb';
import type { PersonWithStats } from '../shared/types';

interface Props {
  people: PersonWithStats[];
  selectedId?: string | null;
  suggestedId?: string;
  onSelect: (person: PersonWithStats) => void;
  autoFocus?: boolean;
}

export default function PersonPicker({
  people,
  selectedId,
  suggestedId,
  onSelect,
  autoFocus,
}: Props) {
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? people.filter((p) => p.name.toLowerCase().includes(q)) : [...people];
    if (suggestedId) {
      const suggested = list.find((p) => p.id === suggestedId);
      if (suggested) {
        return [suggested, ...list.filter((p) => p.id !== suggestedId)];
      }
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [people, query, suggestedId]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query]);

  useEffect(() => {
    setHighlightIdx((i) => Math.min(i, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  const selectPerson = (person: PersonWithStats) => {
    onSelect(person);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      const person = filtered[highlightIdx];
      if (!person) return;
      e.preventDefault();
      selectPerson(person);
    }
  };

  return (
    <div className="person-picker">
      <input
        type="search"
        className="person-picker-search"
        placeholder="Search people…"
        value={query}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={handleKeyDown}
        autoFocus={autoFocus}
      />
      <ul className="person-picker-list" role="listbox">
        {filtered.length === 0 ? (
          <li className="person-picker-empty">
            {people.length === 0 ? 'No people yet — create one below.' : 'No matches'}
          </li>
        ) : (
          filtered.map((person, idx) => (
            <li key={person.id} role="option" aria-selected={selectedId === person.id}>
              <button
                type="button"
                className={`person-picker-row${idx === highlightIdx ? ' highlighted' : ''}${
                  selectedId === person.id ? ' selected' : ''
                }${person.id === suggestedId ? ' suggested' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectPerson(person);
                }}
              >
                <FaceThumb faceId={person.thumbnailFaceId} fallback={person.name} size="md" />
                <span className="person-picker-name">{person.name}</span>
                <span className="person-picker-meta">
                  {person.photoCount} photo{person.photoCount === 1 ? '' : 's'}
                </span>
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
