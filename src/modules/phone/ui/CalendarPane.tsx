import { useCallback, useMemo, useState } from 'react';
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

export default function CalendarPane({ location, unavailableReason }: Props) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);

  const load = useCallback(() => api.getPhoneCalendarEvents(location.id, {}), [location.id]);
  const { items: events, loading, error } = usePhonePaneLoad(load);

  const filteredEvents = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return events;
    return events.filter(
      (ev) =>
        ev.title.toLowerCase().includes(q) ||
        ev.location?.toLowerCase().includes(q) ||
        ev.notes?.toLowerCase().includes(q),
    );
  }, [events, debouncedSearch]);

  return (
    <PhonePaneShell
      unavailableReason={unavailableReason}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: 'Search events…',
        ariaLabel: 'Search calendar events',
      }}
      meta={
        !loading && !error && filteredEvents.length > 0
          ? `${filteredEvents.length.toLocaleString()} events`
          : undefined
      }
      loading={loading}
      error={error}
      empty={
        !loading && !error && filteredEvents.length === 0
          ? debouncedSearch.trim()
            ? 'No events match your search.'
            : 'No calendar events found.'
          : undefined
      }
    >
      <div className="phone-list">
        {filteredEvents.map((ev) => (
          <PhoneListRow
            key={ev.id}
            title={ev.title}
            staticRow
            showAvatar={false}
            preview={`${formatDate(ev.startMs)}${ev.endMs ? ` – ${formatDate(ev.endMs)}` : ''}${ev.allDay ? ' (all day)' : ''}`}
            meta={
              <>
                {ev.location}
                {ev.notes ? ` · ${ev.notes}` : ''}
              </>
            }
          />
        ))}
      </div>
    </PhonePaneShell>
  );
}
