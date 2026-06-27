import { useMemo, useRef, useState } from 'react';
import VirtualList from '../../../components/ui/VirtualList';
import FaceThumb from './FaceThumb';
import EmptyState from '../../../components/ui/EmptyState';
import { useLongPress } from '../../../hooks/useLongPress';
import { useViewport } from '../../../hooks/useViewport';
import { isCompactLayout } from '../../../platform';
import {
  Toolbar,
  ToolbarGroup,
  ToolbarGroups,
  ToolbarSelect,
} from '../../../components/ui/Toolbar';
import type { PersonWithStats } from '../../../shared/types';

export type PeopleSort = 'name' | 'photos' | 'faces' | 'recent';

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

interface Props {
  people: PersonWithStats[];
  selectedId: string | null;
  reviewPendingCount?: number;
  statsLoading?: boolean;
  onSelect: (personId: string) => void;
  onFilterPerson?: (personId: string) => void;
  onAddPerson: (name: string) => void;
  onNavigateReview?: () => void;
  onContextMenu?: (person: PersonWithStats, e: React.MouseEvent) => void;
  onLongPress?: (person: PersonWithStats) => void;
}

export default function PeopleListPane({
  people,
  selectedId,
  reviewPendingCount = 0,
  statsLoading = false,
  onSelect,
  onFilterPerson,
  onAddPerson,
  onNavigateReview,
  onContextMenu,
  onLongPress,
}: Props) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<PeopleSort>('photos');
  const [showAdd, setShowAdd] = useState(false);
  const [addName, setAddName] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const { touchPrimary, layout } = useViewport();
  const compact = isCompactLayout(layout);
  const longPressTargetRef = useRef<PersonWithStats | null>(null);
  const { longPressHandlers } = useLongPress({
    onLongPress: () => {
      const person = longPressTargetRef.current;
      if (person) onLongPress?.(person);
    },
    disabled: !touchPrimary || !onLongPress,
  });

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
      <div className="people-toolbar" role="region" aria-label="People list">
        <div
          className={`library-toolbar__search people-toolbar__search${compact ? ' mobile-docked-search' : ''}`}
        >
          <label className="library-toolbar-search-field">
            <SearchIcon />
            <input
              ref={searchInputRef}
              type="search"
              className="toolbar-search"
              placeholder="Search people…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search people"
            />
            {search ? (
              <button
                type="button"
                className="library-toolbar-search-clear icon-button"
                aria-label="Clear search"
                onClick={() => {
                  setSearch('');
                  searchInputRef.current?.focus();
                }}
              >
                ✕
              </button>
            ) : null}
          </label>
        </div>

        <Toolbar aria-label="People list controls" className="library-toolbar__controls people-toolbar__controls">
          <ToolbarGroups>
            {statsLoading ? (
              <span className="people-stats-loading" role="status" aria-live="polite">
                Updating counts…
              </span>
            ) : null}
            <ToolbarGroup label="Sort">
              <ToolbarSelect value={sort} aria-label="Sort people" onChange={(v) => setSort(v)}>
                <option value="photos">Photo count</option>
                <option value="faces">Face count</option>
                <option value="name">Name</option>
                <option value="recent">Recently added</option>
              </ToolbarSelect>
            </ToolbarGroup>
            <ToolbarGroup label="Actions">
              <button
                type="button"
                className="toolbar-group-btn"
                onClick={() => setShowAdd((v) => !v)}
              >
                Add
              </button>
            </ToolbarGroup>
          </ToolbarGroups>
        </Toolbar>
      </div>

      <div className="people-list-body">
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

      {filtered.length === 0 ? (
        <EmptyState
          className="people-empty-state"
          title="No people yet"
          description="Add someone manually or run AI analysis to detect faces."
        />
      ) : (
        <VirtualList
          className="people-virtual-list"
          items={filtered}
          estimateSize={64}
          getKey={(p) => p.id}
          renderItem={(person) => (
            <button
              type="button"
              className={`people-item people-list-row${selectedId === person.id ? ' active' : ''}`}
              onClick={() => onSelect(person.id)}
              onDoubleClick={() => onFilterPerson?.(person.id)}
              onContextMenu={(e) => onContextMenu?.(person, e)}
              {...(touchPrimary && onLongPress
                ? {
                    onPointerDown: (e: React.PointerEvent) => {
                      longPressTargetRef.current = person;
                      longPressHandlers.onPointerDown(e);
                    },
                    onPointerMove: longPressHandlers.onPointerMove,
                    onPointerUp: longPressHandlers.onPointerUp,
                    onPointerCancel: longPressHandlers.onPointerCancel,
                  }
                : {})}
            >
              <FaceThumb personId={person.id} faceId={person.thumbnailFaceId} fallback={person.name} size="md" />
              <div className="people-item-body">
                <span className="people-name">{person.name}</span>
                <span className="people-count">
                  {person.photoCount} photo{person.photoCount === 1 ? '' : 's'}
                  {person.faceCount > 0
                    ? ` · ${person.faceCount} face${person.faceCount === 1 ? '' : 's'}`
                    : ''}
                </span>
              </div>
            </button>
          )}
        />
      )}

      {reviewPendingCount > 0 && onNavigateReview && (
        <button type="button" className="people-review-cta" onClick={onNavigateReview}>
          {reviewPendingCount} item{reviewPendingCount === 1 ? '' : 's'} need review
        </button>
      )}
      </div>
    </div>
  );
}
