import { useCallback } from 'react';
import { api } from '../../api';
import { formatDate } from '../../format';
import type { ManagedLocation } from '../../shared/types';
import { usePhonePaneLoad } from '../../hooks/usePhonePaneLoad';

interface Props {
  location: ManagedLocation;
}

export default function CalendarPane({ location }: Props) {
  const load = useCallback(() => api.getPhoneCalendarEvents(location.id, {}), [location.id]);
  const { items: events, loading, error } = usePhonePaneLoad(load);

  return (
    <div className="phone-pane">
      <div className="phone-pane-toolbar">
        {!loading && !error && events.length > 0 && (
          <span className="phone-list-meta">{events.length.toLocaleString()} events</span>
        )}
      </div>
      <div className="phone-list">
        {loading && <div className="phone-empty">Loading calendar…</div>}
        {error && <div className="phone-error">{error}</div>}
        {!loading && !error && events.length === 0 && (
          <div className="phone-empty">No calendar events found.</div>
        )}
        {events.map((ev) => (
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
