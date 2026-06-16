import type { ApiClient } from '../shared/api.types';

/** Custom API methods shared between Electron preload and HTTP client. */
export function createPlatformApiOverrides(apiBase: {
  fetchJson: (path: string, init?: RequestInit) => Promise<unknown>;
  subscribeEvent: (event: string, cb: () => void) => () => void;
}): Partial<ApiClient> {
  return {
    checkHealth: async () => {
      try {
        await apiBase.fetchJson('/api/health');
        return true;
      } catch {
        return false;
      }
    },
  };
}
