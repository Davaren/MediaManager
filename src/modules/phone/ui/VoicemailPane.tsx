import { useCallback, useState } from 'react';
import { api } from '../../../api';
import { formatDate } from '../../../format';
import { voicemailAudioUrl } from '../../../mediaUrls';
import type { ManagedLocation, PhoneVoicemailEntry } from '../../../shared/types';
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

function VoicemailRow({
  locationId,
  entry,
}: {
  locationId: string;
  entry: PhoneVoicemailEntry;
}) {
  const title = entry.contactName ?? entry.sender ?? 'Unknown';
  const duration = formatDuration(entry.durationSec);

  return (
    <div className="phone-voicemail-row">
      <PhoneListRow
        title={title}
        staticRow
        showAvatar={false}
        preview={entry.transcript}
        meta={
          <>
            {duration ? <span className="phone-call-duration">{duration}</span> : null}
            <span>{formatDate(entry.dateMs)}</span>
          </>
        }
      />
      <div className="phone-voicemail-actions">
        {entry.audioAvailable ? (
          <>
            <audio controls preload="none" src={voicemailAudioUrl(locationId, entry.id)} />
            <a
              className="button-secondary phone-voicemail-download"
              href={voicemailAudioUrl(locationId, entry.id, true)}
              download
            >
              Download
            </a>
          </>
        ) : (
          <span className="phone-voicemail-unavailable" title="Audio file is not available on disk">
            Audio unavailable
          </span>
        )}
      </div>
    </div>
  );
}

export default function VoicemailPane({ location, unavailableReason }: Props) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);

  const load = useCallback(
    () => api.getPhoneVoicemail(location.id, debouncedSearch || undefined),
    [location.id, debouncedSearch],
  );
  const { items: entries, loading, error } = usePhonePaneLoad(load);

  return (
    <PhonePaneShell
      unavailableReason={unavailableReason}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: 'Search voicemail…',
        ariaLabel: 'Search voicemail',
      }}
      meta={
        !loading && !error && entries.length > 0
          ? `${entries.length.toLocaleString()} messages`
          : undefined
      }
      loading={loading}
      error={error}
      empty={
        !loading && !error && entries.length === 0
          ? debouncedSearch.trim()
            ? 'No voicemail matches your search.'
            : 'No voicemail found in this backup.'
          : undefined
      }
    >
      <VirtualList
        className="phone-list phone-voicemail-list"
        items={entries}
        estimateSize={120}
        getKey={(entry) => entry.id}
        renderItem={(entry) => <VoicemailRow locationId={location.id} entry={entry} />}
      />
    </PhonePaneShell>
  );
}
