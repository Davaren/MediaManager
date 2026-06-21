import { useCallback, useEffect, useRef, useState } from 'react';
import { useOrchestrationPublish } from '../orchestration/OrchestrationProvider';
import type { AiProgress } from '../shared/types';

/** Clear optimistic analyzing state if the server never reports completion. */
const ANALYZE_UI_TIMEOUT_MS = 10 * 60 * 1000;

export function usePhotoAnalysisProgress(photoId: string | undefined) {
  const { registerHandlers } = useOrchestrationPublish();
  const [analyzingPhotoId, setAnalyzingPhotoId] = useState<string | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAnalyzeTimeout = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  const scheduleAnalyzeTimeout = useCallback(() => {
    clearAnalyzeTimeout();
    timeoutRef.current = setTimeout(() => {
      setAnalyzingPhotoId(null);
    }, ANALYZE_UI_TIMEOUT_MS);
  }, [clearAnalyzeTimeout]);

  const onProgress = useCallback(
    (p: AiProgress) => {
      if (p.phase === 'analyzing' && p.photoId) {
        setAnalyzingPhotoId(p.photoId);
        scheduleAnalyzeTimeout();
      } else if (p.phase === 'photo-done' && p.photoId) {
        setAnalyzingPhotoId((current) => (current === p.photoId ? null : current));
        clearAnalyzeTimeout();
      } else if (p.phase === 'done') {
        setAnalyzingPhotoId(null);
        clearAnalyzeTimeout();
      }
    },
    [clearAnalyzeTimeout, scheduleAnalyzeTimeout],
  );

  useEffect(() => {
    return registerHandlers({ handleAiAnalysisProgress: onProgress });
  }, [registerHandlers, onProgress]);

  useEffect(() => () => clearAnalyzeTimeout(), [clearAnalyzeTimeout]);

  const isAnalyzing = !!photoId && analyzingPhotoId === photoId;

  const markAnalyzing = useCallback(
    (id: string) => {
      setAnalyzingPhotoId(id);
      scheduleAnalyzeTimeout();
    },
    [scheduleAnalyzeTimeout],
  );

  return { isAnalyzing, markAnalyzing };
}
