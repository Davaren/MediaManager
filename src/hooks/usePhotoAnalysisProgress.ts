import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { AiProgress } from '../shared/types';

export function usePhotoAnalysisProgress(photoId: string | undefined) {
  const [analyzingPhotoId, setAnalyzingPhotoId] = useState<string | null>(null);

  useEffect(() => {
    return api.onAiProgress((p: AiProgress) => {
      if (p.phase === 'analyzing' && p.photoId) {
        setAnalyzingPhotoId(p.photoId);
      } else if (p.phase === 'photo-done' && p.photoId) {
        setAnalyzingPhotoId((current) => (current === p.photoId ? null : current));
      } else if (p.phase === 'done') {
        setAnalyzingPhotoId(null);
      }
    });
  }, []);

  const isAnalyzing = !!photoId && analyzingPhotoId === photoId;

  const markAnalyzing = useCallback((id: string) => {
    setAnalyzingPhotoId(id);
  }, []);

  return { isAnalyzing, markAnalyzing };
}
