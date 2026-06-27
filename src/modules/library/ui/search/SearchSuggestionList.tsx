import type { SearchSuggestion } from '../../../../shared/librarySearch';

interface Props {
  suggestions: SearchSuggestion[];
  activeIndex: number;
  onSelect: (suggestion: SearchSuggestion) => void;
}

export function SearchSuggestionList({ suggestions, activeIndex, onSelect }: Props) {
  if (suggestions.length === 0) return null;

  return (
    <ul className="search-hub-suggestions" role="listbox">
      {suggestions.map((suggestion, index) => (
        <li key={`${suggestion.type}-${suggestion.type === 'person' ? suggestion.id : suggestion.label}`}>
          <button
            type="button"
            role="option"
            aria-selected={index === activeIndex}
            className={`search-hub-suggestion${index === activeIndex ? ' search-hub-suggestion--active' : ''}`}
            onClick={() => onSelect(suggestion)}
          >
            <span className="search-hub-suggestion-icon">
              {suggestion.type === 'person'
                ? '👤'
                : suggestion.type === 'place'
                  ? '📍'
                  : suggestion.type === 'tag'
                    ? '🏷'
                    : '↩'}
            </span>
            <span className="search-hub-suggestion-label">{suggestion.label}</span>
            {(suggestion.type === 'person' || suggestion.type === 'place') && suggestion.sublabel ? (
              <span className="search-hub-suggestion-meta">{suggestion.sublabel}</span>
            ) : null}
          </button>
        </li>
      ))}
    </ul>
  );
}
