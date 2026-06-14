import { useCallback, useEffect, useState } from 'react';

interface PhonePaneLoadState<T> {
  items: T[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

export function usePhonePaneLoad<T>(loadFn: () => Promise<T[]>): PhonePaneLoadState<T> {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const result = await loadFn();
      setItems(result);
      setError(null);
    } catch (e) {
      setItems([]);
      setError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [loadFn]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { items, loading, error, reload };
}
