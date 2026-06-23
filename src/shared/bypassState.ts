type BypassListener = () => void;

const listeners = new Set<BypassListener>();

export function subscribeBypassChange(listener: BypassListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notifyBypassChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export interface MutableBypass<T extends Record<string, boolean>> {
  bypass: (key: keyof T) => boolean;
  get: (key: keyof T) => boolean;
  set: (key: keyof T, value: boolean) => void;
  setAll: (value: boolean) => void;
  snapshot: () => Record<keyof T, boolean>;
  keys: () => (keyof T)[];
}

export function createMutableBypass<T extends Record<string, boolean>>(
  defaults: T,
): MutableBypass<T> {
  const state: Record<string, boolean> = { ...defaults };
  // Stable reference for useSyncExternalStore getSnapshot (must not allocate when unchanged).
  let cachedSnapshot: T = { ...(defaults) };

  const refreshSnapshot = (): void => {
    cachedSnapshot = { ...(state as T) };
  };

  return {
    bypass: (key) => state[key as string],
    get: (key) => state[key as string],
    set: (key, value) => {
      if (state[key as string] === value) return;
      state[key as string] = value;
      refreshSnapshot();
      notifyBypassChange();
    },
    setAll: (value) => {
      let changed = false;
      for (const key of Object.keys(state)) {
        if (state[key] !== value) {
          state[key] = value;
          changed = true;
        }
      }
      if (changed) {
        refreshSnapshot();
        notifyBypassChange();
      }
    },
    snapshot: () => cachedSnapshot,
    keys: () => Object.keys(state) as (keyof T)[],
  };
}
