type Handler<T> = (payload: T) => void;

const channels = new Map<string, Set<Handler<unknown>>>();

export function emitMobileEvent<T>(channel: string, payload: T): void {
  const handlers = channels.get(channel);
  if (!handlers) return;
  for (const handler of handlers) handler(payload);
}

export function subscribeMobileEvent<T>(channel: string, callback: Handler<T>): () => void {
  let set = channels.get(channel);
  if (!set) {
    set = new Set();
    channels.set(channel, set);
  }
  const listener = callback as Handler<unknown>;
  set.add(listener);
  return () => set!.delete(listener);
}
