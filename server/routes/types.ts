import type { IncomingMessage, ServerResponse } from 'http';
import type { MediaManagerContext } from '../core/context';

export interface HttpHandlerContext {
  ctx: MediaManagerContext;
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  params: Record<string, string>;
  readJsonBody: <T>() => Promise<T>;
  sendJson: (status: number, body: unknown) => void;
}

export type HttpRouteHandler = (context: HttpHandlerContext) => Promise<void> | void;
