import { useCallback, useEffect, useRef, useState } from 'react';

const HIDE_DELAY_MS = 3200;

export function useChromeAutoHide(active: boolean) {
  const [visible, setVisible] = useState(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reveal = useCallback(() => {
    setVisible(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setVisible(false), HIDE_DELAY_MS);
  }, []);

  useEffect(() => {
    if (!active) {
      setVisible(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      return;
    }

    reveal();
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [active, reveal]);

  return { chromeVisible: visible, revealChrome: reveal };
}
