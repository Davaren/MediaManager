import { useCallback, useMemo, useState } from 'react';
import type { ManagedLocation, PhoneAppKind, PhoneAppSummary } from '../../../shared/types';
import { usePhonePaneLoad } from '../../../hooks/usePhonePaneLoad';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import PhonePaneShell from './primitives/PhonePaneShell';
import PhoneListRow from './primitives/PhoneListRow';
import VirtualList from '../../../components/ui/VirtualList';
import { api } from '../../../api';

interface Props {
  location: ManagedLocation;
  apps?: PhoneAppSummary[];
  shellDrillIn?: boolean;
  selectedAppId?: string;
  unavailableReason?: string;
  onSelectApp?: (app: PhoneAppSummary) => void;
}

function appPreview(kind: PhoneAppKind): string | undefined {
  if (kind === 'whatsapp' || kind === 'telegram') return 'Structured chat reader available';
  return undefined;
}

export default function AppsPane({
  location,
  apps: initialApps,
  shellDrillIn = false,
  selectedAppId,
  unavailableReason,
  onSelectApp,
}: Props) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);

  const load = useCallback(async () => {
    if (initialApps && initialApps.length > 0) return initialApps;
    return api.getPhoneApps(location.id);
  }, [initialApps, location.id]);

  const { items: apps, loading, error } = usePhonePaneLoad(load);

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return apps;
    return apps.filter(
      (app) =>
        app.displayName.toLowerCase().includes(q) ||
        app.id.toLowerCase().includes(q),
    );
  }, [apps, debouncedSearch]);

  return (
    <PhonePaneShell
      unavailableReason={unavailableReason}
      search={{ value: search, onChange: setSearch, placeholder: 'Search apps', ariaLabel: 'Search apps' }}
      loading={loading}
      error={error}
      empty={filtered.length === 0 && !loading ? 'No app sandboxes found in this backup.' : undefined}
    >
      <VirtualList
        items={filtered}
        estimateSize={56}
        renderItem={(app) => (
          <PhoneListRow
            key={app.id}
            title={app.displayName}
            preview={appPreview(app.kind) ?? app.id}
            meta={app.fileCount != null ? `${app.fileCount} files` : undefined}
            active={shellDrillIn && selectedAppId === app.id}
            onClick={() => onSelectApp?.(app)}
          />
        )}
      />
    </PhonePaneShell>
  );
}
