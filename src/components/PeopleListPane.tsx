import { useMemo, useState } from 'react';
import VirtualList from './ui/VirtualList';
import FaceThumb from './FaceThumb';
import type { PersonWithStats } from '../shared/types';

export type PeopleSort = 'name' | 'photos' | 'faces' | 'recent';

interface Props {
  people: PersonWithStats[];
  selectedId: string | null;
  reviewPendingCount?: number;
  onSelect: (personId: string) => void;
  onFilterPerson?: (personId: string) => void;
  onAddPerson: (name: string) => void;
  onNavigateReview?: () => void;
}

export default function PeopleListPane({
  people,
  selectedId,
  reviewPendingCount = 0,
  onSelect,
  onFilterPerson,
  onAddPerson,
  onNavigateReview,
}: Props) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<PeopleSort>('photos');
  const [showAdd, setShowAdd] = useState(false);
  const [addName, setAddName] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = people.filter((p) => !p.isPlaceholder);
    if (q) list = list.filter((p) => p.name.toLowerCase().includes(q));
    list = [...list];
    switch (sort) {
      case 'name':
        list.sort((a, b) => a.name.localeCompare(b.name));
        break;
      case 'faces':
        list.sort((a, b) => b.faceCount - a.faceCount || a.name.localeCompare(b.name));
        break;
      case 'recent':
        list.sort((a, b) => b.createdAt - a.createdAt);
        break;
      default:
        list.sort((a, b) => b.photoCount - a.photoCount || a.name.localeCompare(b.name));
    }
    return list;
  }, [people, search, sort]);

  const submitAdd = () => {
    const trimmed = addName.trim();
    if (!trimmed) return;
    onAddPerson(trimmed);
    setAddName('');
    setShowAdd(false);
  };

  return (
    <div className="people-list-pane">
      <div className="people-list-toolbar">
        <h3>People ({filtered.length})</h3>
        <button type="button" className="button-secondary" onClick={() => setShowAdd((v) => !v)}>
          + Add
        </button>
      </div>

      {showAdd && (
        <div className="people-add-row">
          <input
            type="text"
            value={addName}
            placeholder="Person name"
            autoFocus
            onChange={(e) => setAddName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitAdd();
              if (e.key === 'Escape') setShowAdd(false);
            }}
          />
          <button type="button" className="button-primary" onClick={submitAdd}>
            Create
          </button>
        </div>
      )}

      <input
        type="search"
        className="people-search"
        placeholder="Search people…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      <label className="people-sort">
        Sort
        <select value={sort} onChange={(e) => setSort(e.target.value as PeopleSort)}>
          <option value="photos">Photo count</option>
          <option value="faces">Face count</option>
          <option value="name">Name</option>
          <option value="recent">Recently added</option>
        </select>
      </label>

      {filtered.length === 0 ? (
        <p className="people-empty">No people yet. Add someone or run AI analysis.</p>
      ) : (
        <VirtualList
          className="people-virtual-list"
          items={filtered}
          estimateSize={56}
          getKey={(p) => p.id}
          renderItem={(person) => (
            <button
              type="button"
              className={`people-item people-list-row${selectedId === person.id ? ' active' : ''}`}
              onClick={() => onSelect(person.id)}
              onDoubleClick={() => onFilterPerson?.(person.id)}
            >
              <FaceThumb faceId={person.thumbnailFaceId} fallback={person.name} size="md" />
              <div className="people-item-body">
                <span className="people-name">{person.name}</span>
                <span className="people-count">
                  {person.photoCount} photo{person.photoCount === 1 ? '' : 's'}
                </span>
              </div>
            </button>
          )}
        />
      )}

      {reviewPendingCount > 0 && onNavigateReview && (
        <button type="button" className="people-review-cta" onClick={onNavigateReview}>
          {reviewPendingCount} item{reviewPendingCount === 1 ? '' : 's'} need review →
        </button>
      )}
    </div>
  );
}
