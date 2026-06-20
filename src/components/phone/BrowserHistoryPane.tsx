import { useCallback, useState } from 'react';
import { api } from '../../api';
import { formatDate } from '../../format';
import type { ManagedLocation } from '../../shared/types';
import { usePhonePaneLoad } from '../../hooks/usePhonePaneLoad';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import VirtualList from '../ui/VirtualList';

interface Props {
  location: ManagedLocation;
  unavailableReason?: string;
}

export default function BrowserHistoryPane({ location, unavailableReason }: Props) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);

  const load = useCallback(
    () => api.getPhoneBrowserHistory(location.id, debouncedSearch || undefined),
    [location.id, debouncedSearch],
  );
  const { items: entries, loading, error } = usePhonePaneLoad(load);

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
          placeholder="Search browser history…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search browser history"
        />
        {!loading && !error && entries.length > 0 && (
          <span className="phone-list-meta">{entries.length.toLocaleString()} visits</span>
        )}
      </div>
      <div className="phone-list">
        {loading && <div className="phone-empty">Loading browser history…</div>}
        {error && <div className="phone-error">{error}</div>}
        {!loading && !error && entries.length === 0 && (
          <div className="phone-empty">
            {debouncedSearch.trim()
              ? 'No visits match your search.'
              : 'No browser history found in this backup. Safari history requires an encrypted iOS backup; Android Chrome history is often excluded from .ab backups.'}
          </div>
        )}
        {!loading && !error && entries.length > 0 && (
          <VirtualList
            className="phone-list"
            items={entries}
            estimateSize={72}
            getKey={(entry) => entry.id}
            renderItem={(entry) => (
              <div className="phone-list-item static">
                <div className="phone-list-title">{entry.title ?? entry.url}</div>
                {entry.title && <div className="phone-list-preview">{entry.url}</div>}
                <div className="phone-list-meta">
                  {formatDate(entry.visitedMs)}
                  <span className="phone-browser-source-badge">{entry.sourceLabel}</span>
                </div>
              </div>
            )}
          />
        )}
      </div>
    </div>
  );
}
