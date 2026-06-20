export type Unsubscribe = () => void;

export interface EventBus {
  subscribe(event: string, listener: () => void): Unsubscribe;
  emit(event: string): void;
}

export interface PayloadEventBus {
  subscribe<T>(event: string, listener: (payload: T) => void): Unsubscribe;
  emit<T>(event: string, payload: T): void;
}

/** In-memory event bus for shared subscribe/emit semantics. */
export function createEventBus(): EventBus {
  const listeners = new Map<string, Set<() => void>>();

  return {
    subscribe(event, listener) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(listener);
      return () => {
        set?.delete(listener);
        if (set?.size === 0) listeners.delete(event);
      };
    },
    emit(event) {
      const set = listeners.get(event);
      if (!set) return;
      for (const listener of [...set]) {
        try {
          listener();
        } catch {
          // listener errors must not break other subscribers
        }
      }
    },
  };
}

/** Event bus that forwards typed payloads to subscribers. */
export function createPayloadEventBus(): PayloadEventBus {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();

  return {
    subscribe(event, listener) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(listener as (payload: unknown) => void);
      return () => {
        set?.delete(listener as (payload: unknown) => void);
        if (set?.size === 0) listeners.delete(event);
      };
    },
    emit(event, payload) {
      const set = listeners.get(event);
      if (!set) return;
      for (const listener of [...set]) {
        try {
          listener(payload);
        } catch {
          // listener errors must not break other subscribers
        }
      }
    },
  };
}

/** Channel names shared across IPC, SSE, and mobile transports. */
export const APP_EVENT_CHANNELS = {
  photosChanged: 'photos:changed',
  aiProgress: 'ai:progress',
  settingsChanged: 'settings:changed',
} as const;

export type AppEventChannel = (typeof APP_EVENT_CHANNELS)[keyof typeof APP_EVENT_CHANNELS];
