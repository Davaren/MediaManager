import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api';
import { formatDate } from '../../format';
import type { ManagedLocation } from '../../shared/types';
import { usePhonePaneLoad } from '../../hooks/usePhonePaneLoad';

interface Props {
  location: ManagedLocation;
}

export default function CalendarPane({ location }: Props) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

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
    <div className="phone-pane">
      <div className="phone-pane-toolbar">
        <input
          type="search"
          placeholder="Search events…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search calendar events"
        />
        {!loading && !error && filteredEvents.length > 0 && (
          <span className="phone-list-meta">{filteredEvents.length.toLocaleString()} events</span>
        )}
      </div>
      <div className="phone-list">
        {loading && <div className="phone-empty">Loading calendar…</div>}
        {error && <div className="phone-error">{error}</div>}
        {!loading && !error && filteredEvents.length === 0 && (
          <div className="phone-empty">
            {debouncedSearch.trim() ? 'No events match your search.' : 'No calendar events found.'}
          </div>
        )}
        {filteredEvents.map((ev) => (
          <div key={ev.id} className="phone-list-item static">
            <div className="phone-list-title">{ev.title}</div>
            <div className="phone-list-preview">
              {formatDate(ev.startMs)}
              {ev.endMs ? ` – ${formatDate(ev.endMs)}` : ''}
              {ev.allDay ? ' (all day)' : ''}
            </div>
            {ev.location && <div className="phone-list-meta">{ev.location}</div>}
            {ev.notes && <div className="phone-list-preview">{ev.notes}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
