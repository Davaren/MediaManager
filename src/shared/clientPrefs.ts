/** Typed client-side preference storage backed by localStorage on web/desktop. */
export const ClientPrefs = {
  get<T>(key: string, fallback: T, parse: (raw: string) => T = JSON.parse): T {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    try {
      return parse(raw);
    } catch {
      return fallback;
    }
  },

  set(key: string, value: unknown, serialize: (value: unknown) => string = JSON.stringify): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, serialize(value));
  },

  remove(key: string): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  },
};

export const CLIENT_PREF_KEYS = {
  layout: 'layoutPrefs',
  viewMode: 'libraryViewMode',
  assistantFab: 'assistantFabPrefs',
} as const;
