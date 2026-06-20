import { createPayloadEventBus } from '../../shared/eventBus';

const mobileEventBus = createPayloadEventBus();

export function emitMobileEvent<T>(channel: string, payload: T): void {
  mobileEventBus.emit(channel, payload);
}

export function subscribeMobileEvent<T>(
  channel: string,
  callback: (payload: T) => void,
): () => void {
  return mobileEventBus.subscribe(channel, callback);
}

export { mobileEventBus };
