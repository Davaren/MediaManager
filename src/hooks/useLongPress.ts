import { useCallback, useEffect, useRef } from 'react';

interface Options {
  onLongPress: (e: React.PointerEvent | React.TouchEvent) => void;
  onClick?: (e: React.PointerEvent | React.TouchEvent) => void;
  delayMs?: number;
  moveThresholdPx?: number;
  disabled?: boolean;
}

export function useLongPress({
  onLongPress,
  onClick,
  delayMs = 500,
  moveThresholdPx = 12,
  disabled = false,
}: Options) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const longPressRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const getPoint = (e: React.PointerEvent | React.TouchEvent) => {
    if ('touches' in e && e.touches.length > 0) {
      return { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
    if ('clientX' in e) return { x: e.clientX, y: e.clientY };
    return { x: 0, y: 0 };
  };

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (disabled || e.button !== 0) return;
      longPressRef.current = false;
      const pt = getPoint(e);
      startRef.current = pt;
      clearTimer();
      timerRef.current = setTimeout(() => {
        longPressRef.current = true;
        onLongPress(e);
      }, delayMs);
    },
    [disabled, delayMs, onLongPress, clearTimer],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!startRef.current) return;
      const pt = getPoint(e);
      const dx = pt.x - startRef.current.x;
      const dy = pt.y - startRef.current.y;
      if (Math.hypot(dx, dy) > moveThresholdPx) {
        clearTimer();
        startRef.current = null;
      }
    },
    [moveThresholdPx, clearTimer],
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent) => {
      clearTimer();
      if (!longPressRef.current && onClick) onClick(e);
      longPressRef.current = false;
      startRef.current = null;
    },
    [clearTimer, onClick],
  );

  const onPointerCancel = useCallback(() => {
    clearTimer();
    longPressRef.current = false;
    startRef.current = null;
  }, [clearTimer]);

  return {
    longPressHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    },
  };
}
