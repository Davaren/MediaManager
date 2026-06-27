import { useEffect, useState } from 'react';
import { api } from '../api';
import { isElectron } from '../platform';
import { bootMark } from '../shared/bootLog';

/**
 * True once the photo catalog backend is initialized. On Electron this follows
 * `startup:ready`; on web/mobile it tracks general API readiness.
 */
export function useCatalogReady(): boolean {
  const [ready, setReady] = useState(!isElectron());

  useEffect(() => {
    if (!isElectron()) return;
    const wait =
      api.isCatalogReady?.() ??
      api.isReady?.() ??
      Promise.resolve();
    void wait.then(() => {
      bootMark('renderer:catalog-ready');
      setReady(true);
    });
  }, []);

  return ready;
}
