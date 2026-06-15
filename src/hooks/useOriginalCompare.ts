import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';

export function useOriginalCompare(photoId: string, hasEdits: boolean) {
  const [showOriginal, setShowOriginal] = useState(false);
  const [originalSrc, setOriginalSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setShowOriginal(false);
    setOriginalSrc(null);
  }, [photoId]);

  const toggleOriginal = useCallback(async () => {
    if (!hasEdits) return;
    if (showOriginal) {
      setShowOriginal(false);
      return;
    }
    if (originalSrc) {
      setShowOriginal(true);
      return;
    }
    setLoading(true);
    try {
      const b64 = await api.readEditBaseImage(photoId);
      if (b64) {
        setOriginalSrc(`data:image/jpeg;base64,${b64}`);
        setShowOriginal(true);
      }
    } finally {
      setLoading(false);
    }
  }, [hasEdits, showOriginal, originalSrc, photoId]);

  return { showOriginal, originalSrc, loading, toggleOriginal, setShowOriginal };
}
