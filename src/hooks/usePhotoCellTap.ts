import { useCallback, useEffect, useRef } from 'react';

const CLICK_DELAY_MS = 250;
const DOUBLE_TAP_MS = 300;

export interface PhotoCellTapAction {
  onSingle: () => void;
  onDouble: () => void;
  onModifierSelect?: () => void;
}

export function usePhotoCellTap(touchPrimary: boolean) {
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSingleRef = useRef<(() => void) | null>(null);
  const lastTapRef = useRef<{ key: string; time: number } | null>(null);

  const clearClickTimer = useCallback(() => {
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    pendingSingleRef.current = null;
  }, []);

  const flushPendingSingle = useCallback(() => {
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    const pending = pendingSingleRef.current;
    pendingSingleRef.current = null;
    pending?.();
  }, []);

  const cancelPendingTap = useCallback(() => {
    clearClickTimer();
    lastTapRef.current = null;
  }, [clearClickTimer]);

  const handleClick = useCallback(
    (
      key: string,
      e: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
      action: PhotoCellTapAction,
    ) => {
      const ctrl = e.ctrlKey || e.metaKey;
      const shift = e.shiftKey;

      if (ctrl || shift) {
        // Commit any pending single-select before toggling/ranging so ctrl+click
        // right after a plain click does not get overwritten by the delayed timer.
        flushPendingSingle();
        action.onModifierSelect?.();
        return;
      }

      if (touchPrimary) {
        const now = Date.now();
        const last = lastTapRef.current;
        if (last && last.key === key && now - last.time < DOUBLE_TAP_MS) {
          lastTapRef.current = null;
          clearClickTimer();
          action.onDouble();
          return;
        }

        lastTapRef.current = { key, time: now };
        clearClickTimer();
        clickTimerRef.current = setTimeout(() => {
          lastTapRef.current = null;
          action.onSingle();
          clickTimerRef.current = null;
        }, CLICK_DELAY_MS);
        return;
      }

      clearClickTimer();
      pendingSingleRef.current = action.onSingle;
      clickTimerRef.current = setTimeout(() => {
        pendingSingleRef.current = null;
        action.onSingle();
        clickTimerRef.current = null;
      }, CLICK_DELAY_MS);
    },
    [touchPrimary, clearClickTimer, flushPendingSingle],
  );

  const handleDoubleClick = useCallback(
    (action: PhotoCellTapAction) => {
      if (touchPrimary) return;
      clearClickTimer();
      action.onDouble();
    },
    [touchPrimary, clearClickTimer],
  );

  useEffect(() => () => clearClickTimer(), [clearClickTimer]);

  return { handleClick, handleDoubleClick, cancelPendingTap };
}
