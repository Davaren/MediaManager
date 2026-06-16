import { useLayoutEffect, useRef, useState } from 'react';
import { fitVisibleToolbarCount } from '../lib/fitToolbarItems';

const BAR_GAP_PX = 4;

export function useAdaptiveToolbarOverflow(itemCount: number, measureKey: string) {
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState(itemCount);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const measure = measureRef.current;
    if (!container || !measure) return;

    const compute = () => {
      if (itemCount === 0) {
        setVisibleCount(0);
        return;
      }

      const groupWidths: number[] = [];
      for (let count = 0; count <= itemCount; count++) {
        const group = measure.querySelector<HTMLElement>(`[data-measure-count="${count}"]`);
        groupWidths.push(group?.offsetWidth ?? 0);
      }

      const overflowButton = measure.querySelector<HTMLElement>('[data-measure-overflow-button]');
      const overflowWithSeparator = measure.querySelector<HTMLElement>('[data-measure-overflow]');
      const next = fitVisibleToolbarCount({
        groupWidths,
        overflowButtonWidth: overflowButton?.offsetWidth ?? 0,
        overflowWithSeparatorWidth: overflowWithSeparator?.offsetWidth ?? 0,
        availableWidth: container.clientWidth,
        barGap: BAR_GAP_PX,
      });

      setVisibleCount((prev) => (prev === next ? prev : next));
    };

    compute();
    const observer = new ResizeObserver(compute);
    observer.observe(container);
    return () => observer.disconnect();
  }, [itemCount, measureKey]);

  return { containerRef, measureRef, visibleCount };
}
