import { signalAppLoadInteractive } from '../core/context/appLoadInteractive';
import type { HttpRouteHandler } from './types';

export function createStartupHttpHandlers(): Record<string, HttpRouteHandler> {
  return {
    notifyAppLoadInteractive: ({ sendJson }) => {
      signalAppLoadInteractive('renderer');
      sendJson(200, { ok: true });
    },
  };
}
