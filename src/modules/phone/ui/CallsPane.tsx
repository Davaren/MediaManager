import { useCallback, useState } from 'react';
import { api } from '../../../api';
import { formatDate } from '../../../format';
import type { ManagedLocation, PhoneCallEntry } from '../../../shared/types';
import { usePhonePaneLoad } from '../../../hooks/usePhonePaneLoad';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import VirtualList from '../../../components/ui/VirtualList';
import PhonePaneShell from './primitives/PhonePaneShell';
import PhoneListRow from './primitives/PhoneListRow';

interface Props {
  location: ManagedLocation;
  unavailableReason?: string;
}

function formatDuration(sec?: number): string | undefined {
  if (sec == null || sec <= 0) return undefined;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m === 0) return `${s}s`;
  return `${m}m ${s}s`;
}

function directionLabel(direction: PhoneCallEntry['direction']): string {
  switch (direction) {
    case 'incoming':
      return 'Incoming';
    case 'outgoing':
      return 'Outgoing';
    case 'missed':
      return 'Missed';
    default:
      return 'Call';
  }
}

export default function CallsPane({ location, unavailableReason }: Props) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);

  const load = useCallback(
    () => api.getPhoneCalls(location.id, debouncedSearch || undefined),
    [location.id, debouncedSearch],
  );
  const { items: calls, loading, error } = usePhonePaneLoad(load);

  return (
    <PhonePaneShell
      unavailableReason={unavailableReason}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: 'Search calls…',
        ariaLabel: 'Search call history',
      }}
      meta={
        !loading && !error && calls.length > 0
          ? `${calls.length.toLocaleString()} calls`
          : undefined
      }
      loading={loading}
      error={error}
      empty={
        !loading && !error && calls.length === 0
          ? debouncedSearch.trim()
            ? 'No calls match your search.'
            : 'No call history found in this backup. iOS call logs require an encrypted backup with CallHistory.storedata present locally.'
          : undefined
      }
    >
      <VirtualList
        className="phone-list"
        items={calls}
        estimateSize={72}
        getKey={(entry) => entry.id}
        renderItem={(entry) => (
          <PhoneListRow
            title={entry.contactName ?? entry.number ?? 'Unknown'}
            staticRow
            showAvatar={false}
            preview={entry.contactName && entry.number ? entry.number : entry.location}
            meta={
              <>
                <span className={`phone-call-direction phone-call-direction--${entry.direction}`}>
                  {directionLabel(entry.direction)}
                </span>
                {formatDuration(entry.durationSec) ? (
                  <span className="phone-call-duration">{formatDuration(entry.durationSec)}</span>
                ) : null}
                <span>{formatDate(entry.dateMs)}</span>
              </>
            }
          />
        )}
      />
    </PhonePaneShell>
  );
}
