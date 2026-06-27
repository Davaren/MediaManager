import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ManagedLocation, PhoneAppSummary } from '../../../shared/types';
import { api } from '../../../api';
import { appFileDownloadUrl, isPreviewableAppFile } from '../../../mediaUrls';
import NavBackButton from '../../../components/ui/NavBackButton';
import VirtualList from '../../../components/ui/VirtualList';
import PhonePaneShell from './primitives/PhonePaneShell';

interface Props {
  location: ManagedLocation;
  app: PhoneAppSummary;
  pathPrefix?: string;
  shellDrillIn?: boolean;
  onNavigate?: (pathPrefix: string, title: string) => void;
  onBack?: () => void;
}

function formatSize(size?: number): string | undefined {
  if (size == null) return undefined;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export default function AppFilesPane({
  location,
  app,
  pathPrefix = '',
  shellDrillIn = false,
  onNavigate,
  onBack,
}: Props) {
  const [entries, setEntries] = useState<
    Awaited<ReturnType<typeof api.getPhoneAppFiles>>['entries']
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const breadcrumbs = useMemo(() => {
    const parts = pathPrefix.replace(/\\/g, '/').replace(/\/$/, '').split('/').filter(Boolean);
    const crumbs: { label: string; path: string }[] = [{ label: app.displayName, path: '' }];
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      crumbs.push({ label: part, path: acc });
    }
    return crumbs;
  }, [app.displayName, pathPrefix]);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.getPhoneAppFiles(location.id, app.id, pathPrefix, { limit: 500 });
      setEntries(result.entries);
      setHasMore(result.hasMore);
    } catch (e) {
      setEntries([]);
      setHasMore(false);
      setError(e instanceof Error ? e.message : 'Failed to load files');
    } finally {
      setLoading(false);
    }
  }, [app.id, location.id, pathPrefix]);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  const handleEntryClick = (relativePath: string, name: string, isDirectory: boolean) => {
    if (isDirectory) {
      onNavigate?.(relativePath, name);
      return;
    }
    const url = appFileDownloadUrl(location.id, app.id, relativePath, true);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <PhonePaneShell
      toolbarStart={
        shellDrillIn && onBack ? (
          <div className="phone-pane-header-row">
            <NavBackButton onClick={onBack} />
            <span className="phone-pane-header-title">{app.displayName}</span>
          </div>
        ) : undefined
      }
      loading={loading}
      error={error}
      empty={entries.length === 0 && !loading ? 'This folder is empty.' : undefined}
    >
      <nav className="phone-breadcrumbs" aria-label="App folder path">
        {breadcrumbs.map((crumb, index) => (
          <span key={crumb.path || 'root'}>
            {index > 0 ? <span className="phone-breadcrumb-sep">/</span> : null}
            <button
              type="button"
              className="phone-breadcrumb-link"
              disabled={index === breadcrumbs.length - 1}
              onClick={() => onNavigate?.(crumb.path, crumb.label)}
            >
              {crumb.label}
            </button>
          </span>
        ))}
      </nav>
      {hasMore ? (
        <p className="phone-pane-meta">Showing first 500 entries. Narrow the folder to see more.</p>
      ) : null}
      <VirtualList
        items={entries}
        estimateSize={48}
        renderItem={(entry) => (
          <button
            key={entry.relativePath}
            type="button"
            className="phone-list-row phone-app-file-row"
            onClick={() => handleEntryClick(entry.relativePath, entry.name, entry.isDirectory)}
          >
            <span className="phone-app-file-icon">{entry.isDirectory ? '📁' : '📄'}</span>
            <span className="phone-list-row-body">
              <span className="phone-list-title">{entry.name}</span>
              {!entry.isDirectory && entry.size != null ? (
                <span className="phone-list-meta">{formatSize(entry.size)}</span>
              ) : null}
            </span>
            {!entry.isDirectory && isPreviewableAppFile(entry.name) ? (
              <span className="phone-list-meta">Preview</span>
            ) : null}
          </button>
        )}
      />
    </PhonePaneShell>
  );
}
