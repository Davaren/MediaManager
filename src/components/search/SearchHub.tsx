import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api';
import type { GeoPlaceSummary, ManagedLocation, PersonWithStats } from '../../shared/types';
import {
  parseLibrarySearchInput,
  rankSearchSuggestions,
  searchQuerySummary,
  normalizeLibrarySearchState,
  type LibrarySearchState,
  type SearchSuggestion,
} from '../../shared/librarySearch';
import { SearchScenarioBar } from './SearchScenarioBar';
import { SearchSuggestionList } from './SearchSuggestionList';

interface Props {
  open: boolean;
  draft: LibrarySearchState;
  people: PersonWithStats[];
  locations: ManagedLocation[];
  recentQueries?: string[];
  onDraftChange: (draft: LibrarySearchState) => void;
  onApply: (state: LibrarySearchState) => void;
  onClose: () => void;
}

export function SearchHub({
  open,
  draft,
  people,
  locations,
  recentQueries = [],
  onDraftChange,
  onApply,
  onClose,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [inputValue, setInputValue] = useState(draft.rawInput ?? draft.search ?? '');
  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [placeMatches, setPlaceMatches] = useState<GeoPlaceSummary[]>([]);

  useEffect(() => {
    if (open) {
      setInputValue(draft.rawInput ?? draft.search ?? '');
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open, draft.rawInput, draft.search]);

  useEffect(() => {
    const q = inputValue.trim();
    if (q.length < 2) {
      setPlaceMatches([]);
      return;
    }
    let cancelled = false;
    void api.searchGeoPlaces(q, 6).then((places) => {
      if (!cancelled) setPlaceMatches(places);
    });
    return () => {
      cancelled = true;
    };
  }, [inputValue]);

  const parsed = useMemo(
    () =>
      parseLibrarySearchInput(inputValue, {
        people,
        baseState: { sort: draft.sort, kind: draft.kind, groupBy: draft.groupBy },
      }),
    [inputValue, people, draft.sort, draft.kind, draft.groupBy],
  );

  const previewState = useMemo(
    () => ({ ...parsed, rawInput: inputValue }),
    [parsed, inputValue],
  );

  const chips = useMemo(
    () => searchQuerySummary(previewState, people, locations),
    [previewState, people, locations],
  );

  const suggestions = useMemo(
    () => rankSearchSuggestions(inputValue, people, recentQueries, [], placeMatches),
    [inputValue, people, recentQueries, placeMatches],
  );

  const handleApply = () => {
    onApply({ ...normalizeLibrarySearchState(parsed), rawInput: inputValue });
    onClose();
  };

  const handleSuggestionSelect = (suggestion: SearchSuggestion) => {
    if (suggestion.type === 'person') {
      onDraftChange({
        ...previewState,
        personIds: [...new Set([...(previewState.personIds ?? []), suggestion.id])],
        rawInput: inputValue,
      });
    } else if (suggestion.type === 'place') {
      onDraftChange({
        ...previewState,
        placeIds: [...new Set([...(previewState.placeIds ?? []), suggestion.id])],
        rawInput: inputValue,
      });
    } else if (suggestion.type === 'tag') {
      onDraftChange({
        ...previewState,
        tags: [...new Set([...(previewState.tags ?? []), suggestion.label])],
      });
    } else if (suggestion.type === 'recent') {
      setInputValue(suggestion.query);
    }
  };

  const removeChip = (key: string) => {
    const chip = chips.find((c) => c.key === key);
    if (!chip) return;
    if (chip.clear === 'search') {
      setInputValue('');
      onDraftChange({ ...previewState, search: undefined, rawInput: '' });
    } else if (chip.clear === 'date') {
      onDraftChange({ ...previewState, dateFromMs: undefined, dateToMs: undefined });
    } else if (chip.clear === 'personIds') {
      onDraftChange({ ...previewState, personIds: undefined });
    } else if (chip.clear === 'tags') {
      onDraftChange({ ...previewState, tags: undefined });
    } else if (chip.clear === 'resultLimit') {
      onDraftChange({ ...previewState, resultLimit: undefined, recencyIntent: false });
    } else if (chip.clear === 'kind') {
      onDraftChange({ ...previewState, kind: 'all' });
    } else if (chip.clear === 'backupSource') {
      onDraftChange({ ...previewState, backupSource: 'all' });
    } else if (chip.clear === 'placeSearch') {
      onDraftChange({ ...previewState, placeSearch: undefined });
    } else if (chip.clear === 'placeIds') {
      onDraftChange({ ...previewState, placeIds: undefined });
    } else if (chip.clear === 'hasGeo') {
      onDraftChange({ ...previewState, hasGeo: undefined });
    } else if (chip.clear === 'geoBounds') {
      onDraftChange({ ...previewState, geoBounds: undefined });
    } else if (chip.clear === 'groupBy') {
      onDraftChange({ ...previewState, groupBy: 'none' });
    } else {
      onDraftChange({ ...previewState, [chip.clear]: false });
    }
  };

  if (!open) return null;

  return (
    <div className="search-hub-overlay" role="presentation" onClick={onClose}>
      <div
        className="search-hub-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Search library"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="search-hub-input-row">
          <input
            ref={inputRef}
            type="search"
            className="search-hub-input"
            placeholder="Search media, people, places, dates…"
            value={inputValue}
            onChange={(e) => {
              setInputValue(e.target.value);
              setActiveSuggestion(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                handleApply();
              } else if (e.key === 'ArrowDown' && suggestions.length > 0) {
                e.preventDefault();
                setActiveSuggestion((i) => Math.min(i + 1, suggestions.length - 1));
              } else if (e.key === 'ArrowUp' && suggestions.length > 0) {
                e.preventDefault();
                setActiveSuggestion((i) => Math.max(i - 1, 0));
              }
            }}
          />
          <button type="button" className="search-hub-close icon-button" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>

        {chips.length > 0 ? (
          <div className="search-hub-chips">
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                className="filter-chip"
                onClick={() => removeChip(chip.key)}
              >
                {chip.label} ×
              </button>
            ))}
          </div>
        ) : null}

        <SearchScenarioBar
          onApplyScenario={(patch) => {
            onDraftChange({ ...previewState, ...patch });
          }}
        />

        <SearchSuggestionList
          suggestions={suggestions}
          activeIndex={activeSuggestion}
          onSelect={handleSuggestionSelect}
        />

        <button
          type="button"
          className="search-hub-advanced-toggle"
          onClick={() => setAdvancedOpen((v) => !v)}
        >
          Advanced {advancedOpen ? '▴' : '▾'}
        </button>

        {advancedOpen ? (
          <div className="search-hub-advanced">
            <label>
              Kind
              <select
                value={previewState.kind ?? 'all'}
                onChange={(e) =>
                  onDraftChange({
                    ...previewState,
                    kind: e.target.value as LibrarySearchState['kind'],
                  })
                }
              >
                <option value="all">All media</option>
                <option value="photo">Photos</option>
                <option value="video">Videos</option>
                <option value="audio">Audio</option>
              </select>
            </label>
            <label className="search-hub-check">
              <input
                type="checkbox"
                checked={previewState.hasFaces === true}
                onChange={(e) => onDraftChange({ ...previewState, hasFaces: e.target.checked })}
              />
              Has faces
            </label>
            <label className="search-hub-check">
              <input
                type="checkbox"
                checked={previewState.hideNsfw === true}
                onChange={(e) =>
                  onDraftChange({
                    ...previewState,
                    hideNsfw: e.target.checked,
                    nsfwOnly: e.target.checked ? false : previewState.nsfwOnly,
                  })
                }
              />
              Hide NSFW
            </label>
            <label className="search-hub-check">
              <input
                type="checkbox"
                checked={previewState.hasGeo === true}
                onChange={(e) =>
                  onDraftChange({
                    ...previewState,
                    hasGeo: e.target.checked ? true : undefined,
                  })
                }
              />
              Has GPS only
            </label>
          </div>
        ) : null}

        <div className="search-hub-actions">
          <button type="button" className="button-primary" onClick={handleApply}>
            Search
          </button>
        </div>
      </div>
    </div>
  );
}
