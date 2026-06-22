import type { CatalogRequestSyncPayload, CatalogSyncScope } from './topics';

export function resolveSyncScope(payload: { scope?: CatalogSyncScope }): CatalogSyncScope {
  return payload.scope ?? 'full';
}

export function syncScopeAllows(
  scope: CatalogSyncScope,
  allowed: CatalogSyncScope | readonly CatalogSyncScope[],
): boolean {
  if (scope === 'full') return true;
  return allowed.includes(scope);
}

export function isRequestSyncPayload(
  payload: unknown,
): payload is CatalogRequestSyncPayload {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    'reason' in payload &&
    typeof (payload as CatalogRequestSyncPayload).reason === 'string'
  );
}
