import { useCallback, useRef } from 'react';

const SWIPE_THRESHOLD_PX = 56;
const SWIPE_MAX_VERTICAL_PX = 80;

interface Options {
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  enabled?: boolean;
}

export function useSwipeNavigation({ onSwipeLeft, onSwipeRight, enabled = true }: Options) {
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (!enabled || e.touches.length !== 1) return;
      startRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    },
    [enabled],
  );

  const onTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      if (!enabled || !startRef.current) return;
      const touch = e.changedTouches[0];
      if (!touch) {
        startRef.current = null;
        return;
      }
      const dx = touch.clientX - startRef.current.x;
      const dy = touch.clientY - startRef.current.y;
      startRef.current = null;
      if (Math.abs(dy) > SWIPE_MAX_VERTICAL_PX) return;
      if (dx <= -SWIPE_THRESHOLD_PX) onSwipeLeft?.();
      else if (dx >= SWIPE_THRESHOLD_PX) onSwipeRight?.();
    },
    [enabled, onSwipeLeft, onSwipeRight],
  );

  const onTouchCancel = useCallback(() => {
    startRef.current = null;
  }, []);

  return { onTouchStart, onTouchEnd, onTouchCancel };
}
