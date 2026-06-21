import type { ReactNode } from 'react';
import {
  usePatchablePagedStore,
  type UsePatchablePagedStoreOptions,
  type UsePatchablePagedStoreResult,
} from './usePatchablePagedStore';
import type { PatchablePagedStoreConfig } from './types';

interface Props<TItem, TQuery, TSessionMeta> {
  config: PatchablePagedStoreConfig<TItem, TQuery, TSessionMeta>;
  query: TQuery;
  enabled?: boolean;
  options?: UsePatchablePagedStoreOptions;
  children: (store: UsePatchablePagedStoreResult<TItem, TSessionMeta>) => ReactNode;
}

/** Headless render-prop wrapper around usePatchablePagedStore. */
export function PagedStoreHost<TItem, TQuery, TSessionMeta>({
  config,
  query,
  enabled = true,
  options,
  children,
}: Props<TItem, TQuery, TSessionMeta>) {
  const store = usePatchablePagedStore(config, query, { ...options, enabled });
  return <>{children(store)}</>;
}
