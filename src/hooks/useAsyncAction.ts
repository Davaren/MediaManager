import { useCallback, useState } from 'react';

export function useAsyncAction<T extends unknown[]>(
  fn: (...args: T) => Promise<void>,
) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (...args: T) => {
      setLoading(true);
      setError(null);
      try {
        await fn(...args);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [fn],
  );

  const clearError = useCallback(() => setError(null), []);

  return { loading, error, run, clearError };
}
