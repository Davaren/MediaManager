import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { clearPhotoQueryCache } from '@kernel/photo-cache';
import { api } from '../api';
import { useConfirm } from '../context/Confirm';
import { formatBytes } from '../format';
import { clearMediaPrefetchCache, getMediaPrefetchStats } from '../media/MediaPrefetch';
import { thumbLoader } from '../media/ThumbLoader';
import type {
  CacheCategory,
  CacheCategoryStats,
  CacheGroupStats,
  CacheGroupTarget,
  CacheStats,
} from '../shared/types';
import { isMobile } from '../platform';

interface ClientCacheRow {
  id: string;
  label: string;
  description: string;
  fileCount: number;
  bytes: number;
}

type ClearingKey = CacheCategory | 'client' | 'all-safe' | string;

function countQueryCacheEntries(client: ReturnType<typeof useQueryClient>): number {
  return client.getQueryCache().getAll().length;
}

function groupClearingKey(categoryId: CacheCategory, groupId: string): string {
  return `${categoryId}:${groupId}`;
}

function formatGroupMeta(category: CacheCategoryStats, group: CacheGroupStats): string {
  if (category.id === 'memory') {
    return `${group.fileCount} cached quer${group.fileCount === 1 ? 'y' : 'ies'}`;
  }
  return `${group.fileCount} file${group.fileCount === 1 ? '' : 's'} · ${formatBytes(group.bytes)}`;
}

export default function CacheManagementPanel({ embedded = false }: { embedded?: boolean }) {
  const queryClient = useQueryClient();
  const { confirm } = useConfirm();
  const [stats, setStats] = useState<CacheStats | null>(null);
  const [clientRows, setClientRows] = useState<ClientCacheRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clearing, setClearing] = useState<ClearingKey | null>(null);
  const [expanded, setExpanded] = useState<Set<CacheCategory>>(new Set());
  const [message, setMessage] = useState<string | null>(null);

  const refreshClientRows = useCallback(() => {
    const thumbStats = thumbLoader.getStats();
    const prefetchStats = getMediaPrefetchStats();
    setClientRows([
      {
        id: 'thumb-memory',
        label: 'Thumbnail memory',
        description: 'Decoded thumbnail images held in browser memory for fast scrolling.',
        fileCount: thumbStats.entryCount,
        bytes: thumbStats.bytes,
      },
      {
        id: 'media-prefetch',
        label: 'Full-size prefetch',
        description: 'Prefetched full-resolution images for the lightbox and viewer.',
        fileCount: prefetchStats.entryCount,
        bytes: 0,
      },
      {
        id: 'react-query',
        label: 'Photo data cache',
        description: 'Cached photo records and library query results in the app.',
        fileCount: countQueryCacheEntries(queryClient),
        bytes: 0,
      },
    ]);
  }, [queryClient]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    refreshClientRows();
    if (isMobile()) {
      setStats(null);
      setLoading(false);
      return;
    }
    try {
      setStats(await api.getCacheStats());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [refreshClientRows]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggleExpanded = (categoryId: CacheCategory) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  };

  const clearClientCache = (id: string) => {
    if (id === 'thumb-memory') thumbLoader.clear();
    else if (id === 'media-prefetch') clearMediaPrefetchCache();
    else if (id === 'react-query') clearPhotoQueryCache(queryClient);
    refreshClientRows();
    setMessage('Cleared in-app cache.');
  };

  const clearAllClientCaches = () => {
    thumbLoader.clear();
    clearMediaPrefetchCache();
    clearPhotoQueryCache(queryClient);
    refreshClientRows();
    setMessage('Cleared all in-app caches.');
  };

  const clearCategory = async (category: CacheCategoryStats) => {
    if (category.destructive) {
      const ok = await confirm({
        title: `Clear ${category.label.toLowerCase()}?`,
        message:
          `${category.description} You may need to download models again or wait for caches to rebuild.`,
        confirmLabel: 'Clear',
        destructive: true,
      });
      if (!ok) return;
    }

    setClearing(category.id);
    setMessage(null);
    setError(null);
    try {
      const result = await api.clearCache({ categories: [category.id] });
      setMessage(
        `Cleared ${category.label.toLowerCase()}` +
          (result.freedBytes > 0 ? ` (${formatBytes(result.freedBytes)} freed)` : '.'),
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setClearing(null);
    }
  };

  const clearGroup = async (category: CacheCategoryStats, group: CacheGroupStats) => {
    if (category.destructive) {
      const ok = await confirm({
        title: `Clear ${group.label}?`,
        message:
          `${category.description} You may need to download models again or wait for caches to rebuild.`,
        confirmLabel: 'Clear',
        destructive: true,
      });
      if (!ok) return;
    }

    const target: CacheGroupTarget = { category: category.id, groupId: group.id };
    setClearing(groupClearingKey(category.id, group.id));
    setMessage(null);
    setError(null);
    try {
      const result = await api.clearCache({ groups: [target] });
      setMessage(
        `Cleared ${group.label}` +
          (result.freedBytes > 0 ? ` (${formatBytes(result.freedBytes)} freed)` : '.'),
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setClearing(null);
    }
  };

  const clearAllSafeServerCaches = async () => {
    if (!stats) return;
    const safe = stats.categories.filter((c) => c.id !== 'models' && c.bytes + c.fileCount > 0);
    if (safe.length === 0) return;

    setClearing('all-safe');
    setMessage(null);
    setError(null);
    try {
      const result = await api.clearCache({ categories: safe.map((c) => c.id) });
      setMessage(
        `Cleared ${result.cleared.length} cache${result.cleared.length === 1 ? '' : 's'}` +
          (result.freedBytes > 0 ? ` (${formatBytes(result.freedBytes)} freed)` : '.'),
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setClearing(null);
    }
  };

  const serverHasData = stats?.categories.some((c) => c.bytes > 0 || c.fileCount > 0) ?? false;
  const clientHasData = clientRows.some((c) => c.fileCount > 0 || c.bytes > 0);

  return (
    <div className={`cache-management-panel${embedded ? ' cache-management-panel--embedded' : ''}`}>
      {stats && (
        <p className="metadata-hint cache-data-dir">
          Data directory: <code>{stats.userDataDir}</code>
          {stats.totalBytes > 0 && <> · {formatBytes(stats.totalBytes)} on disk</>}
        </p>
      )}

      {error && (
        <p className="metadata-error" role="alert">
          {error}
        </p>
      )}
      {message && <p className="metadata-hint">{message}</p>}

      <div className="cache-section-header">
        <h4 className="people-subsection-title">On disk</h4>
        <button
          type="button"
          className="button-secondary"
          disabled={loading || clearing !== null || !serverHasData}
          onClick={() => void clearAllSafeServerCaches()}
        >
          {clearing === 'all-safe' ? 'Clearing…' : 'Clear all (except models)'}
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={loading || clearing !== null}
          onClick={() => void refresh()}
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {isMobile() ? (
        <p className="metadata-hint">Disk cache management is available in the desktop app.</p>
      ) : loading && !stats ? (
        <p className="metadata-hint">Loading cache stats…</p>
      ) : (
        <ul className="cache-category-list">
          {(stats?.categories ?? []).map((category) => {
            const hasGroups = (category.groups?.length ?? 0) > 0;
            const isExpanded = expanded.has(category.id);

            return (
              <li key={category.id} className="cache-category-block">
                <div className="cache-category-row">
                  <div className="cache-category-info">
                    {hasGroups ? (
                      <button
                        type="button"
                        className="cache-category-expand"
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? 'Hide' : 'Show'} breakdown for ${category.label}`}
                        disabled={clearing !== null}
                        onClick={() => toggleExpanded(category.id)}
                      >
                        <span className={`cache-category-chevron${isExpanded ? ' expanded' : ''}`} aria-hidden>
                          ▶
                        </span>
                        <span className="cache-category-label">{category.label}</span>
                      </button>
                    ) : (
                      <span className="cache-category-label">{category.label}</span>
                    )}
                    <span className="cache-category-meta">
                      {category.id === 'memory'
                        ? `${category.fileCount} cached quer${category.fileCount === 1 ? 'y' : 'ies'}`
                        : `${category.fileCount} file${category.fileCount === 1 ? '' : 's'} · ${formatBytes(category.bytes)}`}
                    </span>
                    <span className="metadata-hint">{category.description}</span>
                  </div>
                  <button
                    type="button"
                    className="button-secondary"
                    disabled={
                      clearing !== null ||
                      (category.id !== 'memory' && category.fileCount === 0 && category.bytes === 0)
                    }
                    onClick={() => void clearCategory(category)}
                  >
                    {clearing === category.id ? 'Clearing…' : 'Clear all'}
                  </button>
                </div>

                {hasGroups && isExpanded && (
                  <ul className="cache-group-list">
                    {category.groups!.map((group) => (
                      <li key={group.id} className="cache-group-row">
                        <div className="cache-group-info">
                          <span className="cache-group-label">{group.label}</span>
                          <span className="cache-category-meta">{formatGroupMeta(category, group)}</span>
                        </div>
                        <button
                          type="button"
                          className="button-secondary"
                          disabled={
                            clearing !== null ||
                            (group.fileCount === 0 && group.bytes === 0)
                          }
                          onClick={() => void clearGroup(category, group)}
                        >
                          {clearing === groupClearingKey(category.id, group.id) ? 'Clearing…' : 'Clear'}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="cache-section-header">
        <h4 className="people-subsection-title">In this app</h4>
        <button
          type="button"
          className="button-secondary"
          disabled={clearing !== null || !clientHasData}
          onClick={clearAllClientCaches}
        >
          Clear all
        </button>
      </div>

      <ul className="cache-category-list">
        {clientRows.map((row) => (
          <li key={row.id} className="cache-category-block">
            <div className="cache-category-row">
              <div className="cache-category-info">
                <span className="cache-category-label">{row.label}</span>
                <span className="cache-category-meta">
                  {row.bytes > 0
                    ? `${row.fileCount} item${row.fileCount === 1 ? '' : 's'} · ${formatBytes(row.bytes)}`
                    : `${row.fileCount} item${row.fileCount === 1 ? '' : 's'}`}
                </span>
                <span className="metadata-hint">{row.description}</span>
              </div>
              <button
                type="button"
                className="button-secondary"
                disabled={clearing !== null || (row.fileCount === 0 && row.bytes === 0)}
                onClick={() => clearClientCache(row.id)}
              >
                Clear
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
