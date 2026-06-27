import { useCallback, useState } from 'react';
import { api } from '../../../api';
import { formatDate } from '../../../format';
import type { ManagedLocation } from '../../../shared/types';
import { usePhonePaneLoad } from '../../../hooks/usePhonePaneLoad';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import VirtualList from '../../../components/ui/VirtualList';
import PhonePaneShell from './primitives/PhonePaneShell';
import PhoneListRow from './primitives/PhoneListRow';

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

  return (
    <PhonePaneShell
      unavailableReason={unavailableReason}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: 'Search web history…',
        ariaLabel: 'Search web history',
      }}
      meta={
        !loading && !error && entries.length > 0
          ? `${entries.length.toLocaleString()} visits`
          : undefined
      }
      loading={loading}
      error={error}
      empty={
        !loading && !error && entries.length === 0
          ? debouncedSearch.trim()
            ? 'No visits match your search.'
            : 'No web history found in this backup. Safari history requires an encrypted iOS backup; Android Chrome history is often excluded from .ab backups.'
          : undefined
      }
    >
      <VirtualList
        className="phone-list"
        items={entries}
        estimateSize={72}
        getKey={(entry) => entry.id}
        renderItem={(entry) => (
          <PhoneListRow
            title={entry.title ?? entry.url}
            staticRow
            showAvatar={false}
            preview={entry.title ? entry.url : undefined}
            meta={
              <>
                {formatDate(entry.visitedMs)}
                <span className="phone-browser-source-badge">{entry.sourceLabel}</span>
              </>
            }
          />
        )}
      />
    </PhonePaneShell>
  );
}
